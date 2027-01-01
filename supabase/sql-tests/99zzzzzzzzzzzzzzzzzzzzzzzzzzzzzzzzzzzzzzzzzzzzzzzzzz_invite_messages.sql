-- Tests for a yes that is for its day, and the notice the evening before (spec 7.19,
-- issue #420). Mia and Max share a household. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4200a01', 'mia.eve@example.com'),
	('00000000-0000-0000-0000-0000e4200a02', 'max.eve@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4200c01', 'Miahemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4200c01'
	where id in ('00000000-0000-0000-0000-0000e4200a01', '00000000-0000-0000-0000-0000e4200a02');
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4200b01', '00000000-0000-0000-0000-0000e4200c01', 'Exempelgatan 2', 'apartment');
insert into public.listing_status (listing_id, household_id, status) values
	('00000000-0000-0000-0000-0000e4200b01', '00000000-0000-0000-0000-0000e4200c01', 'signed');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4200d01', '00000000-0000-0000-0000-0000e4200c01',
		'00000000-0000-0000-0000-0000e4200b01', current_date + 20);

-- A moment that is so many days from today, by the clock in Sweden.
create function pg_temp.at(p_days integer, p_clock text) returns timestamptz language sql as $$
	select ((now() at time zone 'Europe/Stockholm')::date + p_days + p_clock::time) at time zone 'Europe/Stockholm';
$$;
create function pg_temp.eves(p_days integer, p_clock text) returns jsonb language sql as $$
	select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(public.pending_move_eves(pg_temp.at(p_days, p_clock))) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4200d01';
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4200a01"}', false);
set role authenticated;
insert into public.move_part (plan_id, kind, day, starts_at, ends_at) values
	('00000000-0000-0000-0000-0000e4200d01', 'out', (now() at time zone 'Europe/Stockholm')::date + 20, '09:00', '12:00');
select id as out_id from public.move_part where plan_id = '00000000-0000-0000-0000-0000e4200d01' \gset
select public.open_move_invite('00000000-0000-0000-0000-0000e4200b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4200d01' \gset
select test.assert_raises('select public.pending_move_eves()', 'permission denied', 'members do not read who is told');
select test.assert_raises('select * from public.move_eve_notice', 'permission denied', 'nor their table');
reset role;

set role service_role;
select test.assert(pg_temp.eves(19, '18:00') = '[]', 'nobody is told while no friend comes');
reset role;

select set_config('request.jwt.claims', '{}', false);
set role anon;
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004201', 'Kim',
	array[:'out_id']::uuid[], false, null, false, format('{"%s": {"from": null, "until": "11:00"}}', :'out_id')::jsonb);
select test.assert_raises('select public.pending_move_eves()', 'permission denied', 'nor does who has the link');
reset role;

set role service_role;
select test.assert(pg_temp.eves(19, '16:59') = '[]', 'not before five');
select test.assert(pg_temp.eves(18, '18:00') = '[]' and pg_temp.eves(20, '18:00') = '[]', 'only the evening before');
select pg_temp.eves(19, '17:00') as pending \gset
select test.assert(
	jsonb_array_length(:'pending'::jsonb) = 2 and :'pending'::jsonb -> 0 @> jsonb_build_object(
		'coming', 1, 'unsaid', 0, 'told', null, 'day', (now() at time zone 'Europe/Stockholm')::date + 20),
	'both members are told the evening before');
insert into public.move_eve_notice (plan_id, user_id, day)
	select (r ->> 'plan_id')::uuid, (r ->> 'user_id')::uuid, (r ->> 'day')::date
	from jsonb_array_elements(:'pending'::jsonb) r;
select test.assert(pg_temp.eves(19, '18:00') = '[]', 'once');
delete from public.move_eve_notice;
reset role;

-- Moved: a yes was for the day it was given for.
update public.move_part set day = day + 7 where id = :'out_id';
set role service_role;
select test.assert(pg_temp.eves(19, '18:00') = '[]', 'not for a day that has been moved');
select test.assert(pg_temp.eves(26, '18:00') -> 0 @> '{"coming": 0, "unsaid": 1}', 'for the new one the members hear that nobody has said whether it suits');
reset role;
set role anon;
select public.shared_helper_page(:'token', false) -> 'invite' -> 'parts' -> 0 as part \gset
select test.assert(
	(:'part'::jsonb ->> 'coming')::integer = 0 and :'part'::jsonb -> 'stays' = '[]',
	'a yes to another day does not count, nor its hours');
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004201') -> 'parts' -> 0 -> 'was' <> 'null',
	'the friend sees that it has been moved');
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004201', 'Kim', array[:'out_id']::uuid[], false, null);
select test.assert(
	(public.shared_helper_page(:'token', false) -> 'invite' -> 'parts' -> 0 ->> 'coming')::integer = 1,
	'until they say yes to the new one');
reset role;
-- Another time keeps the yes.
update public.move_part set starts_at = '10:00', ends_at = '13:00' where id = :'out_id';
set role anon;
select test.assert(
	(public.shared_helper_page(:'token', false) -> 'invite' -> 'parts' -> 0 ->> 'coming')::integer = 1,
	'a new time takes no yes away');
reset role;
set role service_role;
select test.assert(jsonb_array_length(pg_temp.eves(26, '18:00')) = 2, 'and then the new day has its evening');
reset role;

-- Called off.
update public.move_invite set open = false where plan_id = '00000000-0000-0000-0000-0000e4200d01';
set role service_role;
select test.assert(pg_temp.eves(26, '18:00') = '[]', 'not once the invite is closed');
reset role;
update public.move_invite set open = true where plan_id = '00000000-0000-0000-0000-0000e4200d01';
insert into public.listing_status (listing_id, household_id, status, changed_at) values
	('00000000-0000-0000-0000-0000e4200b01', '00000000-0000-0000-0000-0000e4200c01', 'declined', now() + interval '1 minute');
set role service_role;
select test.assert(pg_temp.eves(26, '18:00') = '[]', 'nor when the home is not theirs any more');
reset role;
