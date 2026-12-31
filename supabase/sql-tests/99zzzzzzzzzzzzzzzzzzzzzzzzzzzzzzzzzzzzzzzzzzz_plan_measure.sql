-- Tests for measurements taken in a home (issue #346, spec 7.21). Kim and Max have a household
-- each. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000346000a01', 'kim.measure@example.com'),
	('00000000-0000-0000-0000-000346000a03', 'max.measure@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a03"}', false);
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a01"}', false);
select public.create_household('Kims hushåll');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-000346000b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000346000a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-000346000b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000346000a03'),
		'Påhittade gatan 1', 'apartment');

create function pg_temp.add(p_columns text, p_values text, p_listing text default 'b01')
returns text language sql as $$
	select format(
		'insert into public.plan_measure (listing_id, %s) values (''00000000-0000-0000-0000-000346000%s'', %s)',
		p_columns, p_listing, p_values
	);
$$;

set role authenticated;
do $$ begin
	execute pg_temp.add('plan_url, room, x, y, width_cm', $q$'p', 'Vardagsrum', 0.3, 0.4, 415$q$);
	execute pg_temp.add('room, length_cm', $q$'Förråd', 180$q$);
	execute pg_temp.add('height_cm', '252');
end $$;
select test.assert((select count(*) = 3 and bool_and(not width_ok and updated_by = auth.uid()) from public.plan_measure),
	'rooms on a plan, rooms on none and the ceiling are kept');

-- As the app does it: only the side that a member changed.
insert into public.plan_measure (listing_id, plan_url, room, length_cm)
	values ('00000000-0000-0000-0000-000346000b01', 'p', 'Vardagsrum', 310)
	on conflict (listing_id, plan_url, room) do update
		set listing_id = excluded.listing_id, plan_url = excluded.plan_url, room = excluded.room,
			length_cm = excluded.length_cm;
select test.assert(
	(select width_cm = 415 and length_cm = 310 and x = 0.3 from public.plan_measure where plan_url = 'p'),
	'one member''s length leaves the other''s width'
);

-- Only a changed length says who measured.
reset role;
insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000346000a02', 'kai.measure@example.com');
update public.profile set household_id =
	(select household_id from public.profile where id = '00000000-0000-0000-0000-000346000a01')
	where id = '00000000-0000-0000-0000-000346000a02';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a02"}', false);
update public.plan_measure set width_ok = true where plan_url = 'p';
select test.assert(
	(select updated_by = '00000000-0000-0000-0000-000346000a01' from public.plan_measure where plan_url = 'p'),
	'a yes does not make it the other member''s measurement'
);
update public.plan_measure set width_cm = 416 where plan_url = 'p';
select test.assert(
	(select updated_by = '00000000-0000-0000-0000-000346000a02' from public.plan_measure where plan_url = 'p'),
	'a new length does'
);
update public.plan_measure set width_cm = 415 where plan_url = 'p';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a01"}', false);

select test.assert_raises(pg_temp.add('room, width_cm', $q$'Hall', 10$q$), 'violates check', 'too narrow');
select test.assert_raises(pg_temp.add('room, width_cm', $q$'Hall', 4000$q$), 'violates check', 'too wide');
select test.assert_raises(pg_temp.add('room, height_cm', $q$'Hall', 250$q$), 'violates check',
	'the ceiling is the whole home''s');
select test.assert_raises(pg_temp.add('plan_url, room, width_cm', $q$'p', '', 250$q$), 'violates check',
	'a width needs a room');
select test.assert_raises(pg_temp.add('room, x, width_cm', $q$'Hall', 0.5, 250$q$), 'violates check',
	'a point has two numbers');
select test.assert_raises(pg_temp.add('room, width_cm', $q$'19811218-9876', 250$q$), 'violates check',
	'no personal identity number');
select test.assert_raises(pg_temp.add('room, width_cm', $q$'Hall', 250$q$, 'b03'),
	'listing_not_in_household', 'not on another household''s home');

select test.assert(
	(select jsonb_array_length(l -> 'plan_measure') = 3 and not (l -> 'plan_measure' -> 0) ? 'household_id'
		from jsonb_array_elements(public.export_my_data() -> 'listing') l),
	'the download has them'
);

-- The other household sees and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a03"}', false);
select test.assert((select count(*) = 0 from public.plan_measure), 'another household reads nothing');
update public.plan_measure set width_cm = 100;
delete from public.plan_measure;
select test.assert_raises(
	$$insert into public.plan_measure (listing_id, household_id, room, width_cm)
		values ('00000000-0000-0000-0000-000346000b03', gen_random_uuid(), 'Hall', 200)$$,
	'permission denied', 'nobody picks the household'
);
set role anon;
select test.assert_raises($$select * from public.plan_measure$$, 'permission denied', 'nor does a visitor');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000346000a01"}', false);
select test.assert((select count(*) = 3 and max(width_cm) = 415 from public.plan_measure),
	'and has changed nothing');
delete from public.plan_measure where room = 'Vardagsrum';
select test.assert((select count(*) = 2 from public.plan_measure), 'a member takes one back');
reset role;
delete from public.listing where id = '00000000-0000-0000-0000-000346000b01';
select test.assert((select count(*) = 0 from public.plan_measure), 'they go with the home');
