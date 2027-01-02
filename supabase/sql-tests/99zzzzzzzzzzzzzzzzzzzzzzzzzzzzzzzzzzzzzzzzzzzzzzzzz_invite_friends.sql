-- Tests for the invite for friends who help with the move (spec 7.19, issue #452). Lisa and
-- Leo share a household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4520a01', 'lisa.invite@example.com'),
	('00000000-0000-0000-0000-0000e4520a02', 'leo.invite@example.com'),
	('00000000-0000-0000-0000-0000e4520a03', 'sam.invite@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4520c01', 'Lisahemmet'),
	('00000000-0000-0000-0000-0000e4520c02', 'Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4520c01'
	where id in ('00000000-0000-0000-0000-0000e4520a01', '00000000-0000-0000-0000-0000e4520a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4520c02'
	where id = '00000000-0000-0000-0000-0000e4520a03';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4520b01', '00000000-0000-0000-0000-0000e4520c01', 'Hemliga gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000e4520b03', '00000000-0000-0000-0000-0000e4520c02', 'Hemliga gatan 3', 'apartment');

create function pg_temp.today() returns date language sql as $$
	select (now() at time zone 'Europe/Stockholm')::date;
$$;
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4520d01', '00000000-0000-0000-0000-0000e4520c01',
		'00000000-0000-0000-0000-0000e4520b01', pg_temp.today() + 5),
	('00000000-0000-0000-0000-0000e4520d03', '00000000-0000-0000-0000-0000e4520c02',
		'00000000-0000-0000-0000-0000e4520b03', pg_temp.today());

set role anon;
select test.assert_raises('select * from public.' || t, 'permission denied', 'anon cannot read ' || t)
	from unnest(array['move_part', 'move_invite', 'move_helper', 'move_helper_part', 'move_helper_notice']) t;
select test.assert_raises(
	$$select public.open_move_invite('00000000-0000-0000-0000-0000e4520b01', 'sv')$$,
	'permission denied', 'anon cannot open an invite');
select test.assert_raises(
	$$select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', null, 'Kim', '{}', false, null)$$,
	'permission denied', 'anon cannot add a person');
select test.assert_raises('select public.pending_helper_answers()', 'permission denied', 'anon reads no answers');
select test.assert_raises('select public.prune_move_helpers()', 'permission denied', 'anon deletes nothing');
reset role;

-- ---------------------------------------------------------------------------
-- The household's side
-- ---------------------------------------------------------------------------

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a01"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.open_move_invite('00000000-0000-0000-0000-0000e4520b01', 'sv')$$,
	'no_parts_ahead', 'an invite has something to ask for');

insert into public.move_part (plan_id, kind, day, starts_at, ends_at, town, floor, lift, needed) values
	('00000000-0000-0000-0000-0000e4520d01', 'out', pg_temp.today() + 5, '09:00', '12:00', ' Exempelstad ', 3, false, 4);
insert into public.move_part (plan_id, kind, name, day) values
	('00000000-0000-0000-0000-0000e4520d01', 'clean', 'Städa gamla lägenheten', pg_temp.today() + 90),
	('00000000-0000-0000-0000-0000e4520d01', 'other', 'Packa', pg_temp.today() - 1);
select id as out_id from public.move_part where kind = 'out' \gset
select id as clean_id from public.move_part where kind = 'clean' \gset
select id as past_id from public.move_part where kind = 'other' \gset

create function pg_temp.part(p_columns text, p_values text) returns text language sql as $$
	select format(
		'insert into public.move_part (plan_id, day, %s) values (''00000000-0000-0000-0000-0000e4520d01'', current_date, %s)',
		p_columns, p_values);
$$;
select test.assert_raises(pg_temp.part('kind', $$'other'$$), 'check', 'a part of their own has a name');
select test.assert_raises(pg_temp.part('kind', $$'party'$$), 'check', 'a known kind');
select test.assert_raises(pg_temp.part('kind, starts_at, ends_at', $$'in', '12:00', '09:00'$$), 'check', 'ends after it starts');
select test.assert_raises(pg_temp.part('kind, ends_at', $$'in', '09:00'$$), 'check', 'no end without a start');
select test.assert_raises(pg_temp.part('kind, needed', $$'in', 21$$), 'check', 'at most 20 friends');
select test.assert_raises(pg_temp.part('kind, name', $$'in', '19900101-1234'$$), 'check', 'no personal identity number');
select test.assert_raises(
	$$insert into public.move_part (plan_id, kind, day) values ('00000000-0000-0000-0000-0000e4520d03', 'in', current_date)$$,
	'foreign key', 'not in another household''s plan');
insert into public.move_part (plan_id, kind, day)
	select '00000000-0000-0000-0000-0000e4520d01', 'in', pg_temp.today() + 20 from generate_series(1, 9);
select test.assert_raises(pg_temp.part('kind', $$'in'$$), 'too_many_parts', 'at most 12 parts');
delete from public.move_part where kind = 'in';

-- A link made before the invite does not become one by itself.
select public.create_helper_link('00000000-0000-0000-0000-0000e4520b01', pg_temp.today() + 93, 'sv') as link_id \gset
select test.assert_raises(
	$$select public.create_helper_link('00000000-0000-0000-0000-0000e4520b01', pg_temp.today() + 94, 'sv')$$,
	'invalid_helper_link', 'a link lasts until 3 days after the last part');
select token from public.helper_link where id = :'link_id' \gset
select test.assert(public.shared_helper_page(:'token') @> '{"invite": null, "invite_closed": false}', 'closed until a member opens it');

reset role;
set role anon;
select set_config('request.jwt.claims', '{}', false);
create function pg_temp.answer(
	p_token text, p_guest integer, p_name text, p_parts uuid[] default '{}',
	p_declined boolean default false, p_note text default null
) returns void language sql as $$
	select public.answer_move_invite(
		p_token, ('00000000-0000-4000-8000-' || lpad(p_guest::text, 12, '0'))::uuid,
		p_name, p_parts, p_declined, p_note);
$$;
select test.assert_raises(format('select pg_temp.answer(%L, 1, ''Kim'', array[%L::uuid])', :'token', :'out_id'),
	'invite_closed', 'a closed invite takes no answer');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a01"}', false);
set role authenticated;
select test.assert(public.open_move_invite('00000000-0000-0000-0000-0000e4520b01', 'sv') is null,
	'the link there is becomes the invite');
select test.assert((select open and opened_at is not null from public.move_invite), 'the invite is open');
select test.assert_raises('select writes from public.move_invite', 'permission denied', 'the counter is the server''s');
select test.assert_raises('update public.move_invite set open = false', 'permission denied', 'opened and closed by functions');
select test.assert_raises(
	format('select pg_temp.answer(%L, 1, ''Lisa'', array[%L::uuid])', :'token', :'out_id'),
	'invite_own', 'a member does not answer their own invite');

-- Someone who answered by phone, and someone who has not.
select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', null, ' Hemliga Robin ',
	array[:'out_id']::uuid[], true, ' Hemlig lapp ') as robin_id \gset
select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', null, 'Alex', '{}', false, null) as alex_id \gset
select test.assert(
	(select name = 'Hemliga Robin' and note = 'Hemlig lapp' and not declined and not from_link and answered_at is null
		from public.move_helper where id = :'robin_id'),
	'who comes to a part has not declined');
select test.assert_raises(
	$$select public.save_move_helper('00000000-0000-0000-0000-0000e4520b03', null, 'X', '{}', false, null)$$,
	'not_found', 'not in another household''s move');
select test.assert_raises(
	$$select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', null, 'X', array[gen_random_uuid()], false, null)$$,
	'parts_changed', 'only to parts of the move');
select test.assert_raises(
	$$select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', null, '  ', '{}', false, null)$$,
	'check', 'a person has a name');
select test.assert_raises(
	$$insert into public.move_helper (household_id, plan_id, name) values
		('00000000-0000-0000-0000-0000e4520c01', '00000000-0000-0000-0000-0000e4520d01', 'X')$$,
	'permission denied', 'people are saved by the function');
reset role;

-- ---------------------------------------------------------------------------
-- The friend's side
-- ---------------------------------------------------------------------------

set role anon;
select set_config('request.jwt.claims', '{}', false);
select public.shared_helper_page(:'token') as payload \gset
select test.assert(
	:'payload'::jsonb #> '{invite,parts,1}' = jsonb_build_object(
		'id', :'out_id', 'kind', 'out', 'name', null, 'day', pg_temp.today() + 5,
		'starts_at', '09:00', 'ends_at', '12:00', 'forecast', null, 'town', 'Exempelstad', 'floor', 3, 'lift', false,
		'needed', 4, 'coming', 1, 'who', '[]'::jsonb, 'stays', '[]'::jsonb, 'times_from', null, 'time_unsaid', false,
		'addresses', '[]'::jsonb, 'addresses_from', null, 'addresses_if_coming', false
	) and jsonb_array_length(:'payload'::jsonb #> '{invite,parts}') = 3
		and (select count(*) from jsonb_object_keys(:'payload'::jsonb -> 'invite')) = 4,
	'the parts by day, with these fields and no others');
select test.assert(position('emlig' in :'payload') = 0 and position('Alex' in :'payload') = 0,
	'no name, note or address');

select test.assert(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') is null, 'nothing answered yet');
select pg_temp.answer(:'token', 1, ' Kim ', array[:'out_id', :'clean_id', :'out_id']::uuid[], false, ' Har bil ');
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') ->> 'name' = 'Kim'
		and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') ->> 'note' = 'Har bil'
		and jsonb_array_length(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') -> 'parts') = 2,
	'the browser sees its own answer');
select test.assert(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000002') is null, 'and no other does');
-- The day is moved after they have said yes, which the answer then tells until they answer again.
reset role;
update public.move_part set day = day + 1, starts_at = '10:00' where id = :'out_id';
set role anon;
select test.assert(
	jsonb_path_query_first(
		public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001'), '$.parts[*] ? (@.kind == "out")'
	) @> jsonb_build_object('day', pg_temp.today() + 6, 'starts_at', '10:00',
		'was', jsonb_build_object('day', pg_temp.today() + 5, 'starts_at', '09:00')),
	'a yes to another day is told apart');
select pg_temp.answer(:'token', 1, 'Kim', array[:'out_id', :'clean_id']::uuid[]);
select test.assert(
	not jsonb_path_exists(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001'), '$.parts[*].was ? (@ != null)'),
	'and is one to the new day once they have answered again');
reset role;
update public.move_part set day = day - 1, starts_at = '09:00' where id = :'out_id';
set role anon;
-- Changed from the same browser.
select pg_temp.answer(:'token', 1, 'Kim', array[:'clean_id']::uuid[]);
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') #> '{parts,0,id}' = to_jsonb(:'clean_id'::text)
		and jsonb_array_length(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') -> 'parts') = 1
		and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') ->> 'note' is null,
	'an answer can be changed');
select pg_temp.answer(:'token', 2, 'Ale', array[:'clean_id']::uuid[], true);
select test.assert(
	(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000002') ->> 'declined')::boolean
		and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000002') -> 'parts' = '[]',
	'who can''t comes to nothing');

create function pg_temp.refused(p_call text, p_code text, p_what text, p_token text) returns void language sql as $$
	select test.assert_raises(replace(p_call, 'TOKEN', quote_literal(p_token)), p_code, p_what);
$$;
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, ''Bo'')', 'invalid_answer', 'yes to something, or no', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, ''  '', ''{}'', true)', 'invalid_answer', 'a name', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, repeat(''x'', 41), ''{}'', true)', 'invalid_answer', 'a short name', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, E''B\no'', ''{}'', true)', 'invalid_answer', 'on one line', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, ''Bo'', ''{}'', true, repeat(''x'', 201))', 'invalid_answer', 'a short note', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, ''Bo'', ''{}'', true, ''19900101-1234'')', 'invalid_answer', 'no personal identity number', :'token');
select pg_temp.refused('select public.answer_move_invite(TOKEN, null, ''Bo'', ''{}'', true, null)', 'invalid_answer', 'a browser', :'token');
select pg_temp.refused('select pg_temp.answer(TOKEN, 3, ''Bo'', array[gen_random_uuid()])', 'parts_changed', 'a part that is gone', :'token');
select pg_temp.refused(format('select pg_temp.answer(TOKEN, 3, ''Bo'', array[%L::uuid])', :'past_id'), 'parts_changed', 'a part that has been', :'token');
select test.assert_raises('select pg_temp.answer(repeat(''0'', 64), 3, ''Bo'', ''{}'', true)', 'invite_closed', 'a made-up token');
reset role;

-- What has been stays as it was when the answer is changed.
insert into public.move_helper_part (helper_id, part_id, plan_id, household_id, day)
	select id, :'past_id', plan_id, household_id, pg_temp.today() - 1 from public.move_helper where name = 'Kim';
set role anon;
select pg_temp.answer(:'token', 1, 'Kim', array[:'out_id']::uuid[]);
reset role;
select test.assert(
	(select count(*) = 2 from public.move_helper_part hp join public.move_helper h on h.id = hp.helper_id where h.name = 'Kim'),
	'a part that has been is left alone');

-- The limits: 40 browsers, and 120 writes an hour. Five answers so far, from two.
set role anon;
select pg_temp.answer(:'token', n, 'Gäst ' || n, '{}', true) from generate_series(3, 40) n;
select pg_temp.refused('select pg_temp.answer(TOKEN, 41, ''Bo'', ''{}'', true)', 'invite_full', 'at most 40 answers', :'token');
select pg_temp.answer(:'token', 40, 'Gäst 40', '{}', true) from generate_series(1, 77);
select pg_temp.refused('select pg_temp.answer(TOKEN, 40, ''Bo'', ''{}'', true)', 'invite_busy', 'at most 120 writes an hour', :'token');
reset role;
update public.move_invite set writes_since = now() - interval '61 minutes';
set role anon;
select pg_temp.answer(:'token', 40, 'Gäst 40', '{}', true);
reset role;
select test.assert((select writes = 1 from public.move_invite), 'a new hour');
delete from public.move_helper where name like 'Gäst%';

-- ---------------------------------------------------------------------------
-- The same person twice, and another household
-- ---------------------------------------------------------------------------

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a02"}', false);
set role authenticated;
select id as ale_id from public.move_helper where name = 'Ale' \gset
select test.assert_raises('select guest_id from public.move_helper', 'permission denied', 'a member cannot answer as a friend');
select test.assert_raises('update public.move_helper set name = ''X''', 'permission denied', 'people are changed by the function');
update public.move_helper set told_apart = true where id = :'ale_id';
select test.assert_raises(format('select public.merge_move_helpers(%L, %L)', :'alex_id', :'robin_id'),
	'not_found', 'only an answer from the link takes another''s place');
select public.merge_move_helpers(:'ale_id', :'robin_id');
select test.assert(
	(select note = 'Hemlig lapp' and declined from public.move_helper where id = :'ale_id')
		and not exists (select 1 from public.move_helper where id = :'robin_id'),
	'the answer stands, with the member''s note');
reset role;
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000002') ->> 'note' is null,
	'which the friend never sees');
reset role;
set role authenticated;
select test.assert((select not corrected from public.move_helper where id = :'ale_id'), 'a note changes no answer');
select public.save_move_helper('00000000-0000-0000-0000-0000e4520b01', :'ale_id', 'Ale',
	array[:'out_id']::uuid[], false, null);
select test.assert((select from_link and not declined and corrected from public.move_helper where id = :'ale_id'),
	'a member can correct an answer');
select public.export_my_data() #> '{move_plan,0}' as exported \gset
select test.assert(
	jsonb_array_length(:'exported'::jsonb -> 'move_part') = 3
		and jsonb_array_length(:'exported'::jsonb -> 'move_helper') = 3
		and (:'exported'::jsonb #>> '{move_invite,open}')::boolean
		and jsonb_path_exists(:'exported'::jsonb, '$.move_helper[*].parts[*]')
		and position('guest_id' in :'exported') = 0 and position('8000-0000' in :'exported') = 0,
	'the download holds the parts, the invite and the people');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a03"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.move_part) + (select count(*) from public.move_invite)
		+ (select count(*) from public.move_helper) + (select count(*) from public.move_helper_part) = 0,
	'another household sees nothing');
update public.move_part set day = current_date;
delete from public.move_part;
update public.move_helper set told_apart = false;
delete from public.move_helper;
select public.close_move_invite('00000000-0000-0000-0000-0000e4520b01');
select test.assert_raises(format('select public.merge_move_helpers(%L, %L)', :'ale_id', :'alex_id'), 'not_found', 'nor merges');
select test.assert_raises(
	format('select public.save_move_helper(''00000000-0000-0000-0000-0000e4520b01'', %L, ''X'', ''{}'', true, null)', :'alex_id'),
	'not_found', 'nor changes a person');
select test.assert_raises($$select public.open_move_invite('00000000-0000-0000-0000-0000e4520b01', 'sv')$$, 'not_found', 'nor opens it');
reset role;
select test.assert(
	(select count(*) from public.move_part) = 3 and (select count(*) from public.move_helper) = 3
		and (select open from public.move_invite) and (select told_apart from public.move_helper where id = :'ale_id'),
	'another household changes nothing');

-- ---------------------------------------------------------------------------
-- Notices, closing and deleting
-- ---------------------------------------------------------------------------

set role service_role;
select public.pending_helper_answers() as pending \gset
select test.assert(
	jsonb_array_length(:'pending'::jsonb) = 2 and jsonb_array_length(:'pending'::jsonb #> '{0,answers}') = 2
		and :'pending'::jsonb #>> '{0,listing_id}' = '00000000-0000-0000-0000-0000e4520b01'
		and position('Alex' in :'pending') = 0,
	'both members are told of the answers from the link');
insert into public.move_helper_notice (plan_id, user_id, told_until)
	select (r ->> 'plan_id')::uuid, (r ->> 'user_id')::uuid, (r ->> 'until')::timestamptz
	from jsonb_array_elements(:'pending'::jsonb) r where r ->> 'user_id' like '%a01';
select test.assert(jsonb_array_length(public.pending_helper_answers()) = 1, 'and once each');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a01"}', false);
set role authenticated;
select public.close_move_invite('00000000-0000-0000-0000-0000e4520b01');
reset role;
set role anon;
select set_config('request.jwt.claims', '{}', false);
select pg_temp.refused('select pg_temp.answer(TOKEN, 1, ''Kim'', ''{}'', true)', 'invite_closed', 'closed: no more answers', :'token');
select test.assert(
	public.shared_helper_page(:'token') -> 'invite' = 'null'
		and (public.shared_helper_page(:'token') -> 'invite_closed')::boolean
		and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') #>> '{parts,1,kind}' = 'out'
		and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000009') is null,
	'only who said yes still sees when and where');
reset role;

-- A revoked link takes no answer either; opening again makes a new one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4520a01"}', false);
set role authenticated;
update public.helper_link set revoked_at = now() where id = :'link_id';
select public.open_move_invite('00000000-0000-0000-0000-0000e4520b01', 'en') as new_link \gset
select test.assert(
	(select language = 'en' and (expires_at at time zone 'Europe/Stockholm')::date = pg_temp.today() + 93
		from public.helper_link where id = :'new_link'),
	'a new link until 3 days after the last part');
reset role;
set role anon;
select set_config('request.jwt.claims', '{}', false);
select pg_temp.refused('select pg_temp.answer(TOKEN, 1, ''Kim'', ''{}'', true)', 'invite_closed', 'a revoked link', :'token');
select test.assert(public.my_move_answer(:'token', '00000000-0000-4000-8000-000000000001') is null, 'which says nothing to anyone');
reset role;

set role service_role;
select test.assert(public.prune_move_helpers() = 0, 'nobody is deleted before the time');
reset role;
update public.move_part set day = pg_temp.today() - 14 - (kind = 'out')::integer;
set role service_role;
select test.assert(public.prune_move_helpers() = 0, 'nor on the fourteenth day');
reset role;
update public.move_part set day = day - 1;
set role service_role;
select test.assert(public.prune_move_helpers() = 3, 'after that the names and answers go');
reset role;
select test.assert(
	(select count(*) from public.move_helper_part) = 0 and (select not open from public.move_invite)
		and (select count(*) from public.move_part) = 3,
	'the invite closes, and the parts are left');

delete from public.move_plan where id = '00000000-0000-0000-0000-0000e4520d01';
select test.assert((select count(*) from public.move_part) + (select count(*) from public.move_invite) = 0,
	'a removed plan takes it all with it');
