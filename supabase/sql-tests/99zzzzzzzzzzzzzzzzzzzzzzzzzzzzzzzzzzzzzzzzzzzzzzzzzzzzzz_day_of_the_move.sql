-- Tests for the day friends help (spec 7.19, issue #456). Mia and Max have a move today;
-- Nora is in another household. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

-- The clock stands still, or the tests would depend on when they run.
create or replace function private.move_clock() returns timestamp language sql stable set search_path = '' as $$
	select (now() at time zone 'Europe/Stockholm')::date + time '08:12';
$$;
select (now() at time zone 'Europe/Stockholm')::date as today \gset

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4560a01', 'mia.day@example.com'),
	('00000000-0000-0000-0000-0000e4560a03', 'max.day@example.com'),
	('00000000-0000-0000-0000-0000e4560a02', 'nora.day@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4560c01', 'Miahemmet'),
	('00000000-0000-0000-0000-0000e4560c02', 'Norahemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4560c01'
	where id in ('00000000-0000-0000-0000-0000e4560a01', '00000000-0000-0000-0000-0000e4560a03');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4560c02'
	where id = '00000000-0000-0000-0000-0000e4560a02';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4560b01', '00000000-0000-0000-0000-0000e4560c01', 'Exempelgatan 5', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4560d01', '00000000-0000-0000-0000-0000e4560c01',
		'00000000-0000-0000-0000-0000e4560b01', :'today');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4560a01"}', false);
set role authenticated;
insert into public.move_part (plan_id, kind, day, starts_at, ends_at, street, town) values
	('00000000-0000-0000-0000-0000e4560d01', 'out', :'today', '09:00', '12:00', 'Exempelgatan 1', 'Exempelstad'),
	('00000000-0000-0000-0000-0000e4560d01', 'in', :'today', '13:00', '16:00', null, null),
	('00000000-0000-0000-0000-0000e4560d01', 'clean', :'today'::date + 1, '10:00', null, null, null);
select id as out_id from public.move_part where kind = 'out' \gset
select id as in_id from public.move_part where kind = 'in' \gset
select id as clean_id from public.move_part where kind = 'clean' \gset
select public.open_move_invite('00000000-0000-0000-0000-0000e4560b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4560d01' \gset
reset role;

\set kim '00000000-0000-4000-8000-000000004561'
\set lo '00000000-0000-4000-8000-000000004562'
select set_config('request.jwt.claims', '{}', false);
set role anon;
select public.answer_move_invite(:'token', :'kim', 'Kim', array[:'out_id', :'in_id', :'clean_id']::uuid[], false, null);
select public.answer_move_invite(:'token', :'lo', 'Lo', array[:'clean_id']::uuid[], false, null);
select test.assert(
	(select array_agg(one -> 'late' ->> 'open' order by one ->> 'day', one ->> 'starts_at') = array['true', 'false', 'false']
	from jsonb_array_elements(public.my_move_answer(:'token', :'kim') -> 'parts') one),
	'from three hours before, on the day');
select test.assert_raises(
	format('select public.say_move_late(%L, %L, %L, 15)', :'token', :'kim', :'in_id'),
	'not_coming', 'not earlier');
select test.assert_raises(
	format('select public.say_move_late(%L, %L, %L, 15)', :'token', :'lo', :'out_id'),
	'not_coming', 'nor to what they do not come to');
select test.assert_raises(
	format('select public.say_move_late(%L, %L, %L, 500)', :'token', :'kim', :'out_id'),
	'invalid_answer', 'nor by any time at all');
select public.say_move_late(:'token', :'kim', :'out_id', 15);
select test.assert(public.my_move_answer(:'token', :'kim') @? '$.parts[*].late ? (@.to == "09:15" && @.open == true)',
	'counted from when they were to be there');
select test.assert_raises('select public.pending_move_lates()', 'permission denied', 'nobody else reads who is late');
select test.assert_raises('select * from public.move_late_notice', 'permission denied', 'nor who has been told');
reset role;

-- The notice, to both members.
select test.assert(public.pending_move_lates() = '[]', 'not while they are still choosing');
update public.move_helper_part set late_said_at = now() - interval '1 minute' where late_to is not null;
select public.pending_move_lates('00000000-0000-0000-0000-0000e4560d01') as told \gset
select test.assert(
	jsonb_array_length(:'told') = 2
	and :'told'::jsonb -> 0 @> '{"soon": true, "told_until": null, "lates": [{"name": "Kim", "to": "09:15", "kind": "out"}]}',
	'both members are told, also in quiet hours');
set role anon;
select public.say_move_late(:'token', :'kim', :'out_id', null);
reset role;
select test.assert((select late_to is null and late_said_at is null from public.move_helper_part where part_id = :'out_id'),
	'taken back before anybody heard of it, it is as if it was never said');
set role anon;
select public.say_move_late(:'token', :'kim', :'out_id', 30);
reset role;
insert into public.move_late_notice (plan_id, user_id, told_until)
	select '00000000-0000-0000-0000-0000e4560d01', id, clock_timestamp() from public.profile
	where household_id = '00000000-0000-0000-0000-0000e4560c01';
set role anon;
select public.say_move_late(:'token', :'kim', :'out_id', null);
reset role;
update public.move_late_notice set told_until = now() - interval '1 hour';
update public.move_helper_part set late_said_at = now() - interval '1 minute' where late_said_at is not null;
select test.assert(
	public.pending_move_lates() -> 0 -> 'lates' = jsonb_build_array(jsonb_build_object('name', 'Kim', 'to', null, 'kind', 'out', 'part', null)),
	'who has been told that they are late is told that they are not');

-- Later than they were to be there: counted from now, to whole five minutes.
update public.move_part set starts_at = '08:00' where id = :'out_id';
set role anon;
select public.say_move_late(:'token', :'kim', :'out_id', 15);
select test.assert(public.my_move_answer(:'token', :'kim') @? '$.parts[*].late ? (@.to == "08:30")', 'counted from now');
reset role;

-- Ticked by a member.
select h.id as kim_id from public.move_helper h where guest_id = :'kim' \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4560a02"}', false);
set role authenticated;
select public.set_move_helper_here(:'kim_id', :'out_id', now());
select test.assert_raises(
	$$select public.set_move_van('00000000-0000-0000-0000-0000e4560b01', 'https://maps.app.goo.gl/abc')$$,
	'not_found', 'another household changes nothing');
reset role;
select test.assert((select here_at is null from public.move_helper_part where part_id = :'out_id'), 'nor ticks anybody');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4560a01"}', false);
set role authenticated;
select public.set_move_helper_here(:'kim_id', :'out_id', now() - interval '5 minutes');
select public.set_move_helper_here(:'kim_id', :'out_id', now());
select public.set_move_helper_here(:'kim_id', :'clean_id', now());
select test.assert((select here_at < now() - interval '4 minutes' from public.move_helper_part where part_id = :'out_id'), 'the first tick stays');
select test.assert((select here_at is null from public.move_helper_part where helper_id = :'kim_id' and part_id = :'clean_id'), 'nobody has come before the day');
select test.assert(public.export_my_data() @? '$.**.move_helper[*].day.* ? (@.here_at != null && @.late_to == "08:30:00")', 'the download has it');

-- The van.
select public.set_move_van('00000000-0000-0000-0000-0000e4560b01', 'https://maps.app.goo.gl/abcDEF12');
select test.assert_raises(
	format('select public.set_move_van(%L, %L)', '00000000-0000-0000-0000-0000e4560b01', bad),
	'violates check', bad)
from unnest(array[
	'https://example.com/maps/x', 'https://www.google.com/mapsx', 'http://maps.app.goo.gl/x', 'https://maps.app.goo.gl.example.com/x',
	'https://maps.app.goo.gl@example.com/x', 'https://www.google.com/url?q=https://example.com',
	'javascript:alert(1)', 'https://maps.app.goo.gl/x y'
]) bad;
reset role;
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert(not (public.my_move_answer(:'token', :'kim') @? '$.parts[*].late ? (@.open == true)'), 'who is there is not late');
select test.assert(public.my_move_answer(:'token', :'kim') ->> 'van' = 'https://maps.app.goo.gl/abcDEF12', 'who sees the address sees the van');
select test.assert(
	public.my_move_answer(:'token', :'lo') ->> 'van' is null and public.shared_helper_page(:'token', false)::text not like '%abcDEF12%',
	'nobody else does');
reset role;
update public.move_invite set show_addresses = 'never';
select test.assert(public.my_move_answer(:'token', :'kim') ->> 'van' is null, 'nor anybody while the addresses do not show');
update public.move_invite set show_addresses = 'now';

-- Times that friends never see are not told by the back way.
update public.move_helper_part set here_at = null, late_to = null;
update public.move_part set starts_at = '13:30' where id = :'in_id';
update public.move_invite set show_times = 'never';
set role anon;
select public.say_move_late(:'token', :'kim', :'in_id', 60);
select test.assert(public.my_move_answer(:'token', :'kim') @? '$.parts[*].late ? (@.to == "09:15")', 'counted from now when the time is not shown');
reset role;

-- Another day starts over, and it all goes with the move.
update public.move_helper_part set day = day - 1 where part_id = :'in_id';
select test.assert((select late_to is null from public.move_helper_part where part_id = :'in_id'), 'a yes to another day starts over');
select public.prune_move_helpers();
select test.assert((select van_url is not null from public.move_invite where plan_id = '00000000-0000-0000-0000-0000e4560d01'), 'the link stays until the last part is over');
delete from public.move_part where id = :'clean_id';
create or replace function private.move_clock() returns timestamp language sql stable set search_path = '' as $$
	select (now() at time zone 'Europe/Stockholm')::date + time '16:30';
$$;
select public.prune_move_helpers();
select test.assert((select van_url is null from public.move_invite where plan_id = '00000000-0000-0000-0000-0000e4560d01'), 'and then it goes');

create or replace function private.move_clock() returns timestamp language sql stable set search_path = '' as $$
	select now() at time zone 'Europe/Stockholm';
$$;
