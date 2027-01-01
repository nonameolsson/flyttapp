-- Tests for what the invite shows, and when (spec 7.19, issue #453). Lisa and Leo share a
-- household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4530a01', 'lisa.show@example.com'),
	('00000000-0000-0000-0000-0000e4530a02', 'leo.show@example.com'),
	('00000000-0000-0000-0000-0000e4530a03', 'sam.show@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4530c01', 'Lisahemmet'),
	('00000000-0000-0000-0000-0000e4530c02', 'Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4530c01'
	where id in ('00000000-0000-0000-0000-0000e4530a01', '00000000-0000-0000-0000-0000e4530a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4530c02'
	where id = '00000000-0000-0000-0000-0000e4530a03';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4530b01', '00000000-0000-0000-0000-0000e4530c01', 'Exempelgatan 1', 'apartment');

create function pg_temp.today() returns date language sql as $$
	select (now() at time zone 'Europe/Stockholm')::date;
$$;
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4530d01', '00000000-0000-0000-0000-0000e4530c01',
		'00000000-0000-0000-0000-0000e4530b01', pg_temp.today() + 20);

create function pg_temp.as_user(p_last text) returns void language sql as $$
	select set_config('request.jwt.claims',
		case when p_last is null then '{}' else format('{"sub":"00000000-0000-0000-0000-0000e4530a0%s"}', p_last) end,
		false);
$$;

select pg_temp.as_user('1');
set role authenticated;
insert into public.move_part (plan_id, kind, day, starts_at, ends_at, town, street, parking) values
	('00000000-0000-0000-0000-0000e4530d01', 'out', pg_temp.today() + 20, '09:00', '12:00', 'Gamlestad', ' Hemliga gatan 1 ', 'Hemlig parkering'),
	('00000000-0000-0000-0000-0000e4530d01', 'in', pg_temp.today() + 21, '13:00', null, 'Nystad', 'Hemliga gatan 2', null),
	('00000000-0000-0000-0000-0000e4530d01', 'clean', pg_temp.today() + 25, null, null, 'Gamlestad', 'Hemliga gatan 1', null);
insert into public.move_part (plan_id, kind, day) values
	('00000000-0000-0000-0000-0000e4530d01', 'trip', pg_temp.today() + 20);
select id as out_id from public.move_part where kind = 'out' \gset
select id as in_id from public.move_part where kind = 'in' \gset
select id as trip_id from public.move_part where kind = 'trip' \gset
select test.assert_raises(
	$$insert into public.move_part (plan_id, kind, day, street) values ('00000000-0000-0000-0000-0000e4530d01', 'in', current_date, repeat('x', 101))$$,
	'check', 'a short address');
select test.assert_raises(
	$$insert into public.move_part (plan_id, kind, day, parking) values ('00000000-0000-0000-0000-0000e4530d01', 'in', current_date, '19900101-1234')$$,
	'check', 'no personal identity number');

create function pg_temp.choose(
	p_times text default 'now', p_addresses text default '7', p_to text default 'coming',
	p_names boolean default false, p_keep integer default 14
) returns void language sql as $$
	select public.set_move_invite('00000000-0000-0000-0000-0000e4530b01', p_times, p_addresses, p_to, p_names, p_keep);
$$;
select test.assert_raises($$select pg_temp.choose(p_times => '2')$$, 'check', 'a known time');
select test.assert_raises($$select pg_temp.choose(p_addresses => 'x')$$, 'check', 'a known choice');
select test.assert_raises($$select pg_temp.choose(p_to => 'nobody')$$, 'check', 'a known audience');
select test.assert_raises($$select pg_temp.choose(p_keep => 90)$$, 'check', 'never kept for long');
select test.assert(
	public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', pg_temp.today(), false) @> '{"names": false, "keep_days": 14}',
	'the household can look before anything is chosen');
select pg_temp.choose();
select test.assert((select not open and show_addresses = '7' from public.move_invite), 'choosing opens nothing');
select test.assert_raises($$update public.move_invite set show_names = true$$, 'permission denied', 'chosen through the function');
select public.open_move_invite('00000000-0000-0000-0000-0000e4530b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4530d01' \gset
reset role;

-- Another household can neither look nor choose.
select pg_temp.as_user('3');
set role authenticated;
select test.assert(public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', current_date, true) is null, 'another household sees no preview');
select test.assert_raises('select pg_temp.choose()', 'not_found', 'nor chooses');
reset role;
select pg_temp.as_user(null);
set role anon;
select test.assert_raises('select pg_temp.choose()', 'permission denied', 'nor does a friend');
select test.assert_raises($$select public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', current_date, true)$$, 'permission denied', 'who has no preview');
select test.assert_raises('select public.pending_address_notices()', 'permission denied', 'nor the notices');
select test.assert_raises('select * from public.move_address_notice', 'permission denied', 'nor their table');

-- ---------------------------------------------------------------------------
-- Addresses a week before, to those who are coming
-- ---------------------------------------------------------------------------

create function pg_temp.answer(p_token text, p_guest integer, p_name text, p_parts uuid[], p_named boolean default false)
returns void language sql as $$
	select public.answer_move_invite(
		p_token, ('00000000-0000-4000-8000-' || lpad(p_guest::text, 12, '0'))::uuid, p_name, p_parts, false, null, p_named);
$$;
create function pg_temp.mine(p_token text, p_guest integer) returns jsonb language sql as $$
	select public.my_move_answer(p_token, ('00000000-0000-4000-8000-' || lpad(p_guest::text, 12, '0'))::uuid);
$$;
create function pg_temp.part(p_payload jsonb, p_kind text) returns jsonb language sql as $$
	select part from jsonb_array_elements(p_payload -> 'parts') part where part ->> 'kind' = p_kind;
$$;
create function pg_temp.page(p_token text) returns jsonb language sql as $$
	select public.shared_helper_page(p_token, false) -> 'invite';
$$;

-- The current app sends six arguments.
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000000001', 'Kim', array[:'out_id', :'trip_id']::uuid[], false, null);
select test.assert(
	position('emlig' in pg_temp.page(:'token')::text) = 0
		and pg_temp.part(pg_temp.page(:'token'), 'out') @> jsonb_build_object(
			'addresses', '[]'::jsonb, 'addresses_from', pg_temp.today() + 13, 'addresses_if_coming', true),
	'no address before its day, only when it comes and to whom');
select test.assert(
	position('emlig' in pg_temp.mine(:'token', 1)::text) = 0
		and pg_temp.part(pg_temp.mine(:'token', 1), 'out') @> jsonb_build_object(
			'addresses_from', pg_temp.today() + 13, 'addresses_if_coming', false),
	'nor to who is coming');
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'clean') @> jsonb_build_object('addresses_from', pg_temp.today() + 13),
	'all addresses come on one day, counted from when the carrying starts');

-- The move is brought forward, and the day follows.
reset role;
update public.move_part set day = day - 14;
set role anon;
select test.assert(position('emlig' in pg_temp.page(:'token')::text) = 0, 'who only looks sees no address');
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 1), 'out') -> 'addresses' =
		'[{"street": "Hemliga gatan 1", "town": "Gamlestad", "parking": "Hemlig parkering"}]'
	and pg_temp.part(pg_temp.mine(:'token', 1), 'trip') #>> '{addresses,1,street}' = 'Hemliga gatan 2'
	and jsonb_array_length(pg_temp.part(pg_temp.mine(:'token', 1), 'trip') -> 'addresses') = 2
	and pg_temp.part(pg_temp.mine(:'token', 1), 'in') is null,
	'who is coming sees the addresses of their own parts');
reset role;
update public.move_part set day = day + 14;
set role anon;
select test.assert(position('emlig' in pg_temp.mine(:'token', 1)::text) = 0, 'put off again, and they are hidden again');

-- To everyone, now.
reset role;
select pg_temp.as_user('2');
set role authenticated;
select pg_temp.choose(p_addresses => 'now', p_to => 'everyone');
reset role;
select pg_temp.as_user(null);
set role anon;
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'in') #>> '{addresses,0,street}' = 'Hemliga gatan 2',
	'the other member can show them to everyone at once');
reset role;
select pg_temp.as_user('1');
set role authenticated;
select pg_temp.choose(p_addresses => 'never');
select test.assert(
	position('emlig' in public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', pg_temp.today() + 25, true)::text) = 0,
	'never is never');
select pg_temp.choose(p_times => '3');
select test.assert(
	pg_temp.part(public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', pg_temp.today() + 17, true), 'out')
		@> '{"starts_at": "09:00", "times_from": null, "addresses": [{"street": "Hemliga gatan 1"}]}'
	and pg_temp.part(public.preview_move_invite('00000000-0000-0000-0000-0000e4530b01', pg_temp.today() + 16, false), 'out')
		@> jsonb_build_object('starts_at', null, 'ends_at', null, 'times_from', pg_temp.today() + 17, 'addresses', '[]'::jsonb),
	'the household sees how it will be');
reset role;

-- ---------------------------------------------------------------------------
-- Times that do not show yet
-- ---------------------------------------------------------------------------

select pg_temp.as_user(null);
set role anon;
select pg_temp.answer(:'token', 2, 'Bo', array[:'out_id']::uuid[]);
select test.assert(
	position('09:00' in pg_temp.page(:'token')::text || pg_temp.mine(:'token', 1)::text) = 0,
	'a hidden time is nowhere on the page');
reset role;
update public.move_part set starts_at = '10:00' where id = :'out_id';
set role anon;
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 1), 'out') -> 'was' = 'null',
	'nor is it told that it was changed');
reset role;
update public.move_part set day = day - 18;
set role anon;
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 2), 'out') @> jsonb_build_object(
		'starts_at', '10:00', 'was', jsonb_build_object('day', pg_temp.today() + 20, 'starts_at', null)),
	'who never saw a time is told of the day alone');
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 1), 'out') #>> '{was,starts_at}' = '09:00',
	'who saw one is told of both');
reset role;
update public.move_part set day = day + 18;

-- ---------------------------------------------------------------------------
-- Names
-- ---------------------------------------------------------------------------

select pg_temp.as_user('1');
set role authenticated;
select public.save_move_helper('00000000-0000-0000-0000-0000e4530b01', null, 'Alex', array[:'out_id']::uuid[], false, null);
select pg_temp.choose(p_names => true);
reset role;
select pg_temp.as_user(null);
set role anon;
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'out') @> '{"coming": 3}'
		and pg_temp.part(pg_temp.page(:'token'), 'out') -> 'who' = '[]',
	'who answered before, or is written down by a member, stays a number');
select pg_temp.answer(:'token', 3, 'Mika', array[:'out_id']::uuid[], true);
select public.name_move_helper(:'token', '00000000-0000-4000-8000-000000000001', true);
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'out') -> 'who' = '["Kim", "Mika"]'
		and (pg_temp.mine(:'token', 1) ->> 'named')::boolean,
	'who agrees is named');
select public.name_move_helper(:'token', '00000000-0000-4000-8000-000000000001', false);
select test.assert(pg_temp.part(pg_temp.page(:'token'), 'out') -> 'who' = '["Mika"]', 'and can take it back');
select test.assert_raises(
	$$select public.name_move_helper(repeat('0', 64), '00000000-0000-4000-8000-000000000001', true)$$,
	'invite_closed', 'only on a link that works');
reset role;
select pg_temp.as_user('1');
set role authenticated;
select pg_temp.choose(p_names => false, p_keep => 30);
reset role;
select pg_temp.as_user(null);
set role anon;
select test.assert(position('Mika' in pg_temp.page(:'token')::text) = 0, 'names can be hidden again');
select pg_temp.answer(:'token', 4, 'Ali', array[:'out_id']::uuid[], true);
select test.assert(not (pg_temp.mine(:'token', 4) ->> 'named')::boolean, 'nobody agrees to what the page does not do');
select test.assert(
	(pg_temp.mine(:'token', 4) ->> 'keep_days')::integer = 30 and (pg_temp.mine(:'token', 1) ->> 'keep_days')::integer = 14,
	'a longer time is for new answers only');
reset role;

-- ---------------------------------------------------------------------------
-- The notice, closing and deleting
-- ---------------------------------------------------------------------------

set role service_role;
select test.assert(public.pending_address_notices() = '[]', 'nothing shows yet');
reset role;
update public.move_part set day = day - 13;
set role service_role;
select test.assert(public.pending_address_notices() = '[]', 'nor is anyone told of what they chose today');
reset role;
update public.move_invite set settings_at = now() - interval '3 days', opened_at = now() - interval '3 days';
set role service_role;
select public.pending_address_notices() as pending \gset
select test.assert(
	jsonb_array_length(:'pending'::jsonb) = 2
		and :'pending'::jsonb -> 0 @> jsonb_build_object('shown_on', pg_temp.today(), 'to', 'coming', 'told', null),
	'both members are told on the day');
insert into public.move_address_notice (plan_id, user_id, shown_on)
	select (r ->> 'plan_id')::uuid, (r ->> 'user_id')::uuid, (r ->> 'shown_on')::date
	from jsonb_array_elements(:'pending'::jsonb) r;
select test.assert(public.pending_address_notices() = '[]', 'once');
reset role;

-- Times that never show must not stop a yes.
update public.move_invite set show_times = 'never';
set role anon;
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000000077', 'Lo', array[:'out_id']::uuid[], false, null);
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 77), 'out') @> '{"starts_at": null, "times_from": null, "time_unsaid": true, "was": null}',
	'the friend is told that there is a time, not which');
reset role;
select test.assert(
	(select not hp.time_known from public.move_helper_part hp join public.move_helper h on h.id = hp.helper_id where h.name = 'Lo'),
	'a time nobody showed is not one they said yes to');
delete from public.move_helper where name = 'Lo';
update public.move_invite set show_times = 'now';

select pg_temp.as_user('1');
set role authenticated;
select public.close_move_invite('00000000-0000-0000-0000-0000e4530b01');
select public.export_my_data() #> '{move_plan,0}' as exported \gset
select test.assert(
	:'exported'::jsonb -> 'move_invite' @> '{"show_addresses": "7", "keep_days": 30}'
		and jsonb_path_exists(:'exported'::jsonb, '$.move_part[*] ? (@.parking == "Hemlig parkering")')
		and jsonb_path_exists(:'exported'::jsonb, '$.move_helper[*].named'),
	'the download holds the settings and the addresses');
reset role;
select pg_temp.as_user(null);
set role anon;
select test.assert(
	position('emlig' in public.shared_helper_page(:'token')::text) = 0
		and pg_temp.part(pg_temp.mine(:'token', 1), 'out') #>> '{addresses,0,street}' = 'Hemliga gatan 1',
	'closed: only who said yes still finds the way');
select test.assert_raises(format('select public.name_move_helper(%L, ''00000000-0000-4000-8000-000000000001'', true)', :'token'),
	'invite_closed', 'and nothing more is answered');
reset role;

update public.move_part set day = pg_temp.today() - 15;
set role service_role;
select test.assert(public.prune_move_helpers() = 3, 'after 14 days those who were promised 14');
reset role;
select test.assert((select count(*) = 2 from public.move_helper), 'not the one promised 30, or whom the members wrote down');
update public.move_invite set keep_days = 3;
set role service_role;
select test.assert(public.prune_move_helpers() = 2, 'a shorter time counts for all');
reset role;
