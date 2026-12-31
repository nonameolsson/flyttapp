-- Tests for the moving plan, its reminders and pausing alerts after the move
-- (spec 7.19). Noa and Eli share a household, Max has another. Uses its own
-- made-up people and listings so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

-- Today in the members' time zone (the default, Europe/Stockholm).
\set today '((now() at time zone ''Europe/Stockholm'')::date)'

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000001991', 'noa199@example.com'),
	('00000000-0000-0000-0000-000000001992', 'eli199@example.com'),
	('00000000-0000-0000-0000-000000001993', 'max199@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001993"}', false);
set role authenticated;
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001991"}', false);
select public.create_household('Noas hushåll');
select public.invite_household_member('eli199@example.com');
reset role;
select test.assert(
	(select a.household_id = b.household_id from public.profile a, public.profile b
		where a.id = '00000000-0000-0000-0000-000000001991'
			and b.id = '00000000-0000-0000-0000-000000001992'),
	'Noa and Eli share a household'
);

insert into public.listing (id, household_id, title, address, created_by)
select '00000000-0000-0000-0199-000000000001', household_id, 'Påhittad trea', 'Exempelgatan 1', id
	from public.profile where id = '00000000-0000-0000-0000-000000001991';
insert into public.listing (id, household_id, title, address, created_by)
select '00000000-0000-0000-0199-000000000002', household_id, 'Max lya', 'Exempelgatan 2', id
	from public.profile where id = '00000000-0000-0000-0000-000000001993';

set role anon;
select test.assert_raises('select * from public.move_plan', 'permission denied', 'anon cannot read plans');
select test.assert_raises('select * from public.move_task', 'permission denied', 'anon cannot read tasks');
reset role;

-- Noa makes the plan.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001991"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0199-000000000001', 'signed');

select public.create_move_plan(
	'00000000-0000-0000-0199-000000000001', :today + 60,
	jsonb_build_array(
		jsonb_build_object('kind', 'notice', 'due_on', :today + 10,
			'assignee_id', '00000000-0000-0000-0000-000000001992',
			'home_of', '00000000-0000-0000-0000-000000001992', 'notice_months', 1),
		jsonb_build_object('kind', 'keys', 'due_on', :today + 61,
			'assignee_id', '00000000-0000-0000-0000-000000001992',
			'home_of', '00000000-0000-0000-0000-000000001992', 'notice_months', 1),
		jsonb_build_object('kind', 'contract', 'due_on', null),
		jsonb_build_object('kind', 'movers', 'due_on', :today + 5),
		jsonb_build_object('kind', 'electricity', 'due_on', :today + 25),
		jsonb_build_object('kind', 'broadband', 'due_on', :today + 32)
	)
) as plan \gset
select test.assert(
	(select count(*) = 6 and bool_and(household_id = private.current_household_id())
		and bool_and(not due_changed and done_at is null) from public.move_task),
	'the plan has its tasks, in the household'
);
select test.assert_raises(
	$$select public.create_move_plan('00000000-0000-0000-0199-000000000001', current_date, '[]')$$,
	'duplicate key',
	'a home has one plan'
);
select test.assert_raises(
	$$select public.create_move_plan('00000000-0000-0000-0199-000000000002', current_date, '[]')$$,
	'listing_not_in_household',
	'no plan for another household''s home'
);
select test.assert_raises(
	format($$insert into public.move_task (plan_id, kind, assignee_id)
		values (%L, 'movers', '00000000-0000-0000-0000-000000001993')$$, :'plan'),
	'move_member_not_in_household',
	'a task cannot go to someone outside the household'
);
select test.assert_raises(
	format($$insert into public.move_task (plan_id, kind, home_of)
		values (%L, 'cleaning', '00000000-0000-0000-0000-000000001993')$$, :'plan'),
	'move_member_not_in_household',
	'nor be about the old home of someone outside it'
);
select test.assert_raises(
	format($$insert into public.move_task (plan_id) values (%L)$$, :'plan'),
	'move_task_titled',
	'a member''s own task needs a title'
);
select test.assert_raises(
	format($$insert into public.move_task (plan_id, title) values (%L, 'Ring 19900101-1234')$$, :'plan'),
	'move_task_title_check',
	'a personnummer in the title is refused'
);
select test.assert_raises(
	$$update public.move_task set note = '19900101-1234'$$,
	'move_task_note_check',
	'a personnummer in the note is refused'
);
-- Printing the furniture plan (issue #349) is a task like the others.
begin;
insert into public.move_task (plan_id, kind, due_on) values (:'plan', 'furnishing', :today + 53);
select test.assert(
	(select count(*) = 1 from public.move_task where kind = 'furnishing' and title is null),
	'printing the furniture plan can be a task, named by its kind'
);
rollback;
select test.assert_raises(
	format($$insert into public.move_task (plan_id, kind) values (%L, 'dancing')$$, :'plan'),
	'move_task_kind_check',
	'a kind the app does not know is refused'
);
select test.assert_raises(
	'select public.pending_move_reminders()', 'permission denied',
	'members cannot read pending moving reminders'
);
select test.assert_raises(
	$$insert into public.move_reminder (task_id, user_id, due_on, lead_days)
		select id, auth.uid(), current_date, 1 from public.move_task limit 1$$,
	'permission denied',
	'members cannot write moving reminders'
);

-- Moving the move-in date leaves done tasks and dates changed by hand.
update public.move_task set due_on = :today + 20, due_changed = true where kind = 'electricity';
update public.move_task set done_at = now() where kind = 'broadband';
insert into public.move_task (plan_id, title, due_on) values (:'plan', 'Köp gardiner', :today + 40);
select public.reschedule_move_plan(:'plan', :today + 70, (
	select jsonb_agg(jsonb_build_object('id', id, 'due_on', :today + 8)) from public.move_task
));
select test.assert(
	(select move_in_on = :today + 70 from public.move_plan)
		and (select count(*) = 4 from public.move_task
			where due_on = :today + 8 and kind in ('notice', 'keys', 'movers', 'contract'))
		and (select due_on = :today + 20 from public.move_task where kind = 'electricity')
		and (select due_on = :today + 32 from public.move_task where kind = 'broadband')
		and (select due_on = :today + 40 from public.move_task where kind = 'custom'),
	'only open tasks with their first date follow the move-in date'
);

-- Eli sees and changes the same plan; Max sees nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001992"}', false);
select test.assert((select count(*) from public.move_task) = 7, 'Eli sees the same tasks');
update public.move_task set note = 'Ring på måndag' where kind = 'movers';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001993"}', false);
select test.assert(
	(select count(*) from public.move_task) = 0 and (select count(*) from public.move_plan) = 0,
	'Max sees no other household''s plan'
);
update public.move_task set note = 'hej';
delete from public.move_task;
delete from public.move_plan;
select test.assert_raises(
	format($$select public.reschedule_move_plan(%L, current_date, '[]')$$, :'plan'),
	'not_found', 'Max cannot move another household''s plan'
);
select test.assert_raises(
	format($$insert into public.move_task (plan_id, title) values (%L, 'x')$$, :'plan'),
	'move_plan_not_in_household', 'Max cannot add to another household''s plan'
);
reset role;
select test.assert(
	(select count(*) = 7 and bool_and(note is distinct from 'hej') from public.move_task),
	'Max changed and removed nothing'
);

-- Which reminders are due. The dates were set long ago, as after some weeks.
create temporary view due as
	select (r ->> 'user_id')::uuid as user_id, t ->> 'kind' as kind, t -> 'lead_days' as lead_days,
		(t ->> 'id')::uuid as id, (t ->> 'due_on')::date as due_on
	from jsonb_array_elements(public.pending_move_reminders()) r,
		jsonb_array_elements(r -> 'tasks') t;
alter table public.move_task disable trigger move_task_check;
update public.move_task set due_on = :today + 5 where kind in ('notice', 'movers');
update public.move_task set due_on = :today + 1 where kind = 'electricity';
update public.move_task set due_on = :today - 1 where kind = 'contract';

select test.assert((select count(*) from due) = 0, 'lead times passed when the date was set are skipped');

update public.move_task set due_set_at = now() - interval '40 days';
select test.assert(
	(select count(*) = 1 and bool_and(user_id = '00000000-0000-0000-0000-000000001992'
			and lead_days = '[14, 7]') from due where kind = 'notice'),
	'Eli''s notice reminds Eli only, with its earlier lead times'
);
select test.assert(
	(select bool_and(t ->> 'home_of' = '00000000-0000-0000-0000-000000001992'
			and t ->> 'home_name' is not null)
		from jsonb_array_elements(public.pending_move_reminders()) r,
			jsonb_array_elements(r -> 'tasks') t
		where t ->> 'kind' = 'notice'),
	'the reminder says whose home it is about'
);
select test.assert(
	(select count(*) = 2 and count(distinct user_id) = 2 and bool_and(lead_days = '[7]')
		from due where kind = 'movers'),
	'a task for both reminds both'
);
select test.assert(
	(select count(*) = 2 and bool_and(lead_days = '[7, 1]') from due where kind = 'electricity'),
	'the day before, both lead times go out as one'
);
select test.assert(
	not exists (select 1 from due where kind in ('contract', 'broadband', 'custom')),
	'past dates, done tasks and far dates do not remind'
);

-- What was sent is not due again, per member; a new date is.
insert into public.move_reminder (task_id, user_id, due_on, lead_days, sent_at)
	select id, user_id, due_on, l::smallint, now()
	from due, jsonb_array_elements_text(lead_days) l
	where user_id = '00000000-0000-0000-0000-000000001991';
select test.assert(
	not exists (select 1 from due where user_id = '00000000-0000-0000-0000-000000001991')
		and exists (select 1 from due where user_id = '00000000-0000-0000-0000-000000001992'),
	'sent reminders are not due again for that member'
);
update public.move_task set due_on = :today + 6 where kind = 'movers';
select test.assert(
	(select count(*) from due where user_id = '00000000-0000-0000-0000-000000001991') = 1,
	'a moved date reminds again'
);
alter table public.move_task enable trigger move_task_check;

set role service_role;
insert into public.notification (user_id, kind, title, body, url)
values ('00000000-0000-0000-0000-000000001991', 'move', 'Boka flytthjälp', 'Text', '/listings');
insert into public.job_run (run_id, stage, started_at, finished_at, counts)
values (gen_random_uuid(), 'move_reminders', now(), now(), '{}');
reset role;

-- A home that is no longer signed reminds no one.
insert into public.listing_status (listing_id, household_id, status, changed_at)
select id, household_id, 'declined', now() + interval '1 second' from public.listing
	where id = '00000000-0000-0000-0199-000000000001';
select test.assert((select count(*) from due) = 0, 'no reminders once the home is not signed');

-- Pausing alerts: a new fetched listing alerts Eli but not Noa.
insert into public.listing (id, household_id, title, address, first_seen_at)
select '00000000-0000-0000-0199-000000000003', household_id, 'Ny tvåa', 'Exempelgatan 3', now()
	from public.profile where id = '00000000-0000-0000-0000-000000001991';
update public.user_preferences set digest_mode = 'with_alerts', digest_time = '00:00'
	where user_id in ('00000000-0000-0000-0000-000000001991', '00000000-0000-0000-0000-000000001992');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001991"}', false);
set role authenticated;
update public.user_preferences
	set alerts_paused = true, search_asked_plan_id = :'plan' where user_id = auth.uid();
reset role;
select test.assert(
	(select array_agg(r ->> 'user_id') from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' like '%0000199_') = array['00000000-0000-0000-0000-000000001992'],
	'a member who paused alerts gets none, the other still does'
);
select test.assert(
	(select array_agg(r ->> 'user_id') from jsonb_array_elements(public.pending_digests()) r
		where r ->> 'user_id' in ('00000000-0000-0000-0000-000000001991', '00000000-0000-0000-0000-000000001992')
	) = array['00000000-0000-0000-0000-000000001992'],
	'nor the digest'
);
update public.user_preferences set alerts_paused = false
	where user_id = '00000000-0000-0000-0000-000000001991';
select test.assert(
	(select instant_alerts_from is not null from public.user_preferences
		where user_id = '00000000-0000-0000-0000-000000001991'),
	'turning alerts on again starts from now'
);

-- The export holds the plan, the other member as "other member".
set role authenticated;
select public.export_my_data()::jsonb as noa \gset
select test.assert(
	jsonb_array_length((:'noa'::jsonb) -> 'move_plan') = 1
		and jsonb_array_length((:'noa'::jsonb) -> 'move_plan' -> 0 -> 'move_task') = 7
		and (:'noa'::jsonb) -> 'move_plan' -> 0 ->> 'created_by' = 'you'
		and (select count(*) from jsonb_array_elements((:'noa'::jsonb) -> 'move_plan' -> 0 -> 'move_task') t
			where t ->> 'assignee_id' = 'other member') = 2
		and (select count(*) from jsonb_array_elements((:'noa'::jsonb) -> 'move_plan' -> 0 -> 'move_task') t
			where t ->> 'home_of' = 'other member') = 2
		and not ((:'noa'::jsonb) -> 'move_plan' -> 0 ? 'household_id')
		and jsonb_array_length((:'noa'::jsonb) -> 'move_reminder') = 3,
	'the export holds the household''s plan and the user''s own reminders'
);

-- Eli leaves: the tasks about Eli's old home go, the others stay for Noa.
update public.move_task set assignee_id = '00000000-0000-0000-0000-000000001992' where kind = 'movers';
-- Noa had offered to hand in Eli's keys: still Eli's home.
update public.move_task set assignee_id = '00000000-0000-0000-0000-000000001991' where kind = 'keys';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001992"}', false);
select test.assert(public.leave_household() = 'left', 'Eli leaves');
select test.assert((select count(*) from public.move_task) = 0, 'Eli no longer sees the plan');
reset role;
select test.assert(
	(select count(*) = 5 and bool_and(assignee_id is null) and bool_and(kind not in ('notice', 'keys'))
		from public.move_task),
	'the plan stays, without the leaver''s own home'
);

-- Removing the plan removes its tasks and frees the answer.
update public.user_preferences set search_asked_plan_id = :'plan'
	where user_id = '00000000-0000-0000-0000-000000001991';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001991"}', false);
set role authenticated;
delete from public.move_plan where id = :'plan';
reset role;
select test.assert(
	(select count(*) from public.move_task) = 0
		and (select search_asked_plan_id is null from public.user_preferences
			where user_id = '00000000-0000-0000-0000-000000001991'),
	'removing the plan removes its tasks'
);
