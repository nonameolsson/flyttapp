-- Tests for a time on a moving task and the two tasks of moving day (spec 7.19,
-- issue #360). Kim and Lo share a household, Max has another.

\set ON_ERROR_STOP on
\set QUIET on
\set today '((now() at time zone ''Europe/Stockholm'')::date)'
\set kim '{"sub":"00000000-0000-0000-0000-000000003601"}'
\set lo '{"sub":"00000000-0000-0000-0000-000000003602"}'
\set max '{"sub":"00000000-0000-0000-0000-000000003603"}'
\set kimid '''00000000-0000-0000-0000-000000003601'''

insert into auth.users (id, email) values
	(:kimid, 'kim360@example.com'),
	('00000000-0000-0000-0000-000000003602', 'lo360@example.com'),
	('00000000-0000-0000-0000-000000003603', 'max360@example.com');

select set_config('request.jwt.claims', :'max', false);
set role authenticated;
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', :'kim', false);
select public.create_household('Kims hushåll');
select public.invite_household_member('lo360@example.com');
reset role;
insert into public.listing (id, household_id, title, address, created_by)
select '00000000-0000-0000-0360-000000000001', household_id, 'Påhittad tvåa', 'Exempelgatan 1', id
	from public.profile where id = :kimid;
set role authenticated;
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0360-000000000001', 'signed');
select public.create_move_plan(
	'00000000-0000-0000-0360-000000000001', :today + 60,
	jsonb_build_array(
		jsonb_build_object('kind', 'prepare', 'due_on', :today + 57),
		jsonb_build_object('kind', 'handover', 'due_on', :today + 60)
	)
) as plan \gset
select test.assert(
	(select array_agg(kind order by kind) = '{handover,prepare}' and bool_and(at_time is null)
		from public.move_task),
	'a new plan has the two tasks of moving day, without a time'
);

-- A time, by either member.
update public.move_task set at_time = '10:30' where kind = 'handover';
select set_config('request.jwt.claims', :'lo', false);
select test.assert(
	(select at_time = '10:30' from public.move_task where kind = 'handover'),
	'the other member sees the time'
);
insert into public.move_task (plan_id, title, due_on, at_time)
	values (:'plan', 'Bilen kommer', :today + 60, '08:00');
select test.assert(
	(select public.export_my_data()::text like '%10:30%'),
	'the time is in the data a member downloads'
);

-- The day goes, and the time with it.
update public.move_task set due_on = null where title = 'Bilen kommer';
select test.assert(
	(select at_time is null from public.move_task where title = 'Bilen kommer'),
	'without a day there is no time'
);

select test.assert_raises(
	format('insert into public.move_task (plan_id, kind) values (%L, ''handover'')', :'plan'),
	'duplicate key value violates unique constraint "move_task_once_idx"',
	'the keys are collected once'
);

-- Another household sees and changes nothing.
select set_config('request.jwt.claims', :'max', false);
update public.move_task set at_time = '23:00' where plan_id = :'plan';
select test.assert(
	(select count(*) = 0 from public.move_task where at_time is not null),
	'another household cannot read the times'
);
select test.assert_raises(
	format(
		'insert into public.move_task (plan_id, title, due_on, at_time) values (%L, ''x'', current_date, ''09:00'')',
		:'plan'
	),
	'move_plan_not_in_household',
	'another household cannot add a time'
);
reset role;
select test.assert(
	(select at_time = '10:30' from public.move_task where plan_id = :'plan' and kind = 'handover'),
	'nor change them'
);
set role anon;
select test.assert_raises(
	'select at_time from public.move_task',
	'permission denied for table move_task',
	'no one signed out reads the times'
);
reset role;
