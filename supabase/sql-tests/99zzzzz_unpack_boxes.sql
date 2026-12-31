-- Tests for unpacking (issue #380, spec 7.19): what became of a box, what broke
-- in it, and the plan's task for the last boxes. Ada and Bea share a household,
-- Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000038a1', 'ada.unpack@example.com'),
	('00000000-0000-0000-0000-0000000038a2', 'bea.unpack@example.com'),
	('00000000-0000-0000-0000-0000000038a3', 'cleo.unpack@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a1"}', false);
select public.create_household('Adas hushåll');
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000038a1')
	where id = '00000000-0000-0000-0000-0000000038a2';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000380a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000038a1'),
		'Påhittade gatan 2', 'apartment');
insert into public.listing_status (listing_id, status, changed_by) values
	('00000000-0000-0000-0000-0000000380a1', 'signed', '00000000-0000-0000-0000-0000000038a1');

set role authenticated;
select public.create_move_plan('00000000-0000-0000-0000-0000000380a1', '2026-11-20', '[]') as plan \gset
insert into public.moving_box (id, plan_id, number)
	select gen_random_uuid(), :'plan', n from generate_series(1, 4) n;

-- Done is in the new home too, and only that says so.
update public.moving_box set done_as = 'unpacked', done_at = '2026-12-01 10:00Z' where number = 1;
select test.assert(
	(select done_by = auth.uid() and done_at = '2026-12-01 10:00Z' and in_at = done_at and out_at = done_at
		from public.moving_box where number = 1),
	'an unpacked box has come'
);
update public.moving_box set done_as = null, done_at = null where number = 1;
select test.assert(
	(select num_nulls(out_at, out_by, in_at, in_by, done_as, done_at, done_by) = 7
		from public.moving_box where number = 1),
	'taking that back takes back that it came'
);
update public.moving_box set in_at = '2026-12-01 09:00Z' where number = 1;
update public.moving_box set done_as = 'unpacked', done_at = '2026-12-01 10:00Z' where number = 1;
update public.moving_box set done_as = null where number = 1;
select test.assert(
	(select in_at = '2026-12-01 09:00Z' and done_at is null from public.moving_box where number = 1),
	'but not a tick of its own'
);

-- The latest decision counts, by when it was made.
update public.moving_box set done_as = 'unpacked', done_at = '2026-12-01 10:00Z' where number = 1;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a2"}', false);
update public.moving_box set done_as = 'stored', done_at = '2026-12-01 12:00Z' where number = 1;
select test.assert(
	(select done_as = 'stored' and done_by = auth.uid() from public.moving_box where number = 1), 'a later one'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a1"}', false);
update public.moving_box set done_as = 'given', done_at = '2026-12-01 11:00Z' where number = 1;
update public.moving_box set done_as = 'stored', done_at = '2026-12-01 13:00Z' where number = 1;
select test.assert(
	(select done_as = 'stored' and done_by <> auth.uid() and done_at = '2026-12-01 12:00Z'
		from public.moving_box where number = 1),
	'not one sent late, and the same again changes nothing'
);
update public.moving_box set out_at = null where number = 1;
select test.assert(
	(select num_nulls(out_at, in_at, done_as, done_at, done_by) = 5 from public.moving_box where number = 1),
	'a box still in the old home is not unpacked'
);
select test.assert_raises(
	$$update public.moving_box set done_as = 'lost', done_at = now() where number = 1$$,
	'moving_box_done_as_check', 'only what the app has words for'
);
select test.assert_raises(
	'update public.moving_box set done_by = auth.uid()', 'permission denied', 'who did it is not chosen'
);
update public.moving_box set damage = 'Två glas' where number = 1;
select test.assert_raises(
	$$update public.moving_box set damage = '19900101-1239' where number = 1$$,
	'moving_box_damage_check', 'no personal identity number'
);

-- The plan's task: once, when the app asks and a box has come.
select test.assert(
	(select count(*) = 0 from public.move_task where kind = 'boxes'), 'never by itself'
);
select public.add_boxes_task(:'plan');
select test.assert(
	(select count(*) = 0 from public.move_task where kind = 'boxes'), 'nor before a box has come'
);
update public.moving_box set in_at = now() where number = 2;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a3"}', false);
select public.add_boxes_task(:'plan');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a1"}', false);
select test.assert(
	(select count(*) = 0 from public.move_task where kind = 'boxes'), 'nor for another household'
);
select public.add_boxes_task(:'plan');
select public.add_boxes_task(:'plan');
select test.assert(
	(select count(*) = 1 and min(due_on) = (now() at time zone 'Europe/Stockholm')::date + 30
			and bool_and(done_at is null)
		from public.move_task where plan_id = :'plan' and kind = 'boxes'),
	'the last boxes have a day, a month from now when the move has been'
);
update public.moving_box set done_as = 'unpacked', done_at = now() where number < 4;
select test.assert(
	(select done_at is null from public.move_task where kind = 'boxes'), 'one box is left'
);
update public.moving_box set done_as = 'stored', done_at = now() where number = 4;
select test.assert(
	(select done_at is not null from public.move_task where kind = 'boxes'), 'the last box ticks the task'
);
update public.moving_box set done_as = null where number = 4;
select test.assert(
	(select done_at is null from public.move_task where kind = 'boxes'), 'and opens it again'
);
delete from public.moving_box where number = 4;
select test.assert(
	(select done_at is not null from public.move_task where kind = 'boxes'),
	'the last closed box may also be removed'
);
insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), :'plan', 5);

-- One reminder, on the day, with how many are left; none when none is.
reset role;
update public.move_task set done_at = null, due_on = (now() at time zone 'Europe/Stockholm')::date + 1
	where plan_id = :'plan' and kind = 'boxes';
update public.move_task set due_set_at = now() - interval '9 days' where plan_id = :'plan';
create temp view due_boxes as
	select t from jsonb_array_elements(public.pending_move_reminders()) r,
		jsonb_array_elements(r -> 'tasks') t
	where t ->> 'kind' = 'boxes';
select test.assert((select count(*) = 0 from due_boxes), 'nothing the day before');
update public.move_task set due_on = due_on - 1 where plan_id = :'plan' and kind = 'boxes';
update public.move_task set due_set_at = now() - interval '9 days' where plan_id = :'plan';
select test.assert(
	(select count(*) = 2 and bool_and((t ->> 'boxes_left')::int = 1 and t -> 'lead_days' = '[0]') from due_boxes),
	'both members, on the day'
);
update public.moving_box set done_as = 'given', done_at = now() where plan_id = :'plan' and number = 5;
update public.move_task set done_at = null where plan_id = :'plan' and kind = 'boxes';
select test.assert((select count(*) = 0 from due_boxes), 'no box is closed');

-- A removed task never comes back.
set role authenticated;
delete from public.move_task where kind = 'boxes';
insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), :'plan', 6);
update public.moving_box set in_at = now() where number = 6;
select public.add_boxes_task(:'plan');
select test.assert(
	(select count(*) = 0 from public.move_task where kind = 'boxes'), 'a removed task stays removed'
);
select test.assert_raises(
	'update public.move_plan set boxes_task_at = null', 'permission denied', 'members do not reset it'
);

-- The other member's part of the export has no id, and Cleo reaches nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a2"}', false);
select public.export_my_data()::jsonb as bea \gset
select test.assert(
	(select p #>> '{moving_box,1,done_by}' = 'other member' and p #>> '{moving_box,0,damage}' = 'Två glas'
		from jsonb_array_elements((:'bea'::jsonb) -> 'move_plan') p),
	'the export has what became of the boxes'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a3"}', false);
update public.moving_box set done_as = null, damage = 'Cleo';
reset role;

-- Asked for with every box already done: the task is done too.
delete from public.moving_box where plan_id = :'plan' and done_as is null;
update public.move_plan set boxes_task_at = null where id = :'plan';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000038a1"}', false);
set role authenticated;
select public.add_boxes_task(:'plan');
reset role;
select test.assert(
	(select done_at is not null from public.move_task where plan_id = :'plan' and kind = 'boxes'),
	'no box is left when the task comes'
);
select test.assert(
	(select count(*) = 4 from public.moving_box where plan_id = :'plan' and done_as is not null)
		and not exists (select 1 from public.moving_box where damage = 'Cleo'),
	'another household changes nothing'
);

-- Other files count the tasks of every plan.
delete from public.move_plan where id = :'plan';
