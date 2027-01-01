-- Tests for who to call about the move (spec 7.19, issue #396). Kim and Lo share a
-- household, Max has another. Uses its own made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on
\set today '((now() at time zone ''Europe/Stockholm'')::date)'
\set kim '{"sub":"00000000-0000-0000-0000-000000003961"}'
\set lo '{"sub":"00000000-0000-0000-0000-000000003962"}'
\set max '{"sub":"00000000-0000-0000-0000-000000003963"}'

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000003961', 'kim396@example.com'),
	('00000000-0000-0000-0000-000000003962', 'lo396@example.com'),
	('00000000-0000-0000-0000-000000003963', 'max396@example.com');

select set_config('request.jwt.claims', :'max', false);
set role authenticated;
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', :'kim', false);
select public.create_household('Kims hushåll');
select public.invite_household_member('lo396@example.com');
reset role;
insert into public.listing (id, household_id, title, address, created_by)
select '00000000-0000-0000-0396-000000000001', household_id, 'Påhittad tvåa', 'Exempelgatan 1', id
	from public.profile where id = '00000000-0000-0000-0000-000000003961';
set role authenticated;
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0396-000000000001', 'signed');
select public.create_move_plan(
	'00000000-0000-0000-0396-000000000001', :today + 60,
	jsonb_build_array(
		jsonb_build_object('kind', 'movers', 'due_on', :today + 20),
		jsonb_build_object('kind', 'electricity', 'due_on', :today + 21),
		jsonb_build_object('kind', 'contract', 'due_on', null)
	)
);
select id as movers from public.move_task where kind = 'movers' \gset
select id as electricity from public.move_task where kind = 'electricity' \gset

-- A contact, used on two tasks and changed in one place.
select public.set_move_contact(:'movers', null, 'Flytt AB', '0812345678', null, 'flyttfirma');
select id as contact from public.move_contact \gset
select public.set_move_contact(:'electricity', :'contact');
select public.set_move_contact(:'electricity', :'contact', 'Flytt & El AB', '0812345678', 'hej@example.com', null);
select test.assert(
	(select count(*) = 2 and bool_and(c.name = 'Flytt & El AB')
		from public.move_task t join public.move_contact c on c.id = t.contact_id),
	'a contact on two tasks is changed in one place'
);
select test.assert_raises(
	format('select public.set_move_contact(%L, null, %L)', :'movers', 'Ingen väg'),
	'move_contact_reachable', 'a contact needs a number or an address'
);
select test.assert_raises(
	format('select public.set_move_contact(%L, null, %L, %L)', :'movers', '900101-1234', '0812345678'),
	'violates check constraint', 'a personal identity number is refused'
);
select test.assert_raises(
	'insert into public.move_contact (plan_id, name, phone) select plan_id, ''X'', ''0812345678'' from public.move_task limit 1',
	'permission denied', 'contacts are written by the function only'
);

-- Another household reaches none of it.
select set_config('request.jwt.claims', :'max', false);
select test.assert((select count(*) = 0 from public.move_contact), 'Max sees no contacts');
select test.assert_raises(format('select public.set_move_contact(%L, null)', :'movers'),
	'move_task_not_found', 'Max cannot change who a task is about');
select test.assert_raises(format('select public.log_move_call(%L, %L)', :'movers', 'done'),
	'move_task_not_found', 'Max cannot log a call');
select test.assert_raises(format('select public.add_move_task_note(%L, %L)', :'movers', 'hej'),
	'move_task_not_found', 'Max cannot add a note');
select test.assert(
	position('Flytt & El AB' in public.export_my_data()::text) = 0, 'nor in Max''s data');
reset role;
set role anon;
select test.assert_raises('select * from public.move_contact', 'permission denied', 'anon reads no contacts');
reset role;
set role authenticated;

-- Lo calls and waits; Kim sees who.
select set_config('request.jwt.claims', :'lo', false);
select public.log_move_call(:'movers', 'waiting', :today + 3);
select public.add_move_task_note(:'movers', 'Lo 4 januari: Ringer upp.');
select public.add_move_task_note(:'movers', 'Lo 5 januari: Offert på väg.');
select set_config('request.jwt.claims', :'kim', false);
select test.assert(
	(select called_by = '00000000-0000-0000-0000-000000003962' and call_result = 'waiting'
		and follow_up_on = :today + 3 and called_at is not null
		and note = E'Lo 4 januari: Ringer upp.\nLo 5 januari: Offert på väg.'
		from public.move_task where id = :'movers'),
	'a call says who made it and what came of it, and its notes add up'
);
-- Another day is not another call, and a note sent twice is one.
select public.log_move_call(:'movers', 'waiting', :today + 4, true);
select public.add_move_task_note(:'movers', 'Lo 5 januari: Offert på väg.');
select test.assert(
	(select called_by = '00000000-0000-0000-0000-000000003962' and follow_up_on = :today + 4
		and note like '%Offert på väg.' and note not like '%Offert%Offert%'
		from public.move_task where id = :'movers'),
	'a new day to follow up keeps who called'
);
select test.assert_raises(format('select public.log_move_call(%L, %L)', :'movers', 'waiting'),
	'move_task_follow_up', 'waiting needs a day');
select test.assert_raises(format('select public.log_move_call(%L, %L)', :'movers', 'maybe'),
	'invalid_call_result', 'only known answers');

-- Done ticks the task, with what was written; the undo puts back the call before it.
select called_at as before_at, called_by as before_by from public.move_task where id = :'movers' \gset
select public.log_move_call(:'movers', 'done', null, false, 'Kim 6 januari: Bokat.');
select test.assert(
	(select done_at is not null and called_by = '00000000-0000-0000-0000-000000003961'
		and call_result is null and note like '%Bokat.'
		from public.move_task where id = :'movers'), 'done ticks it');
select public.restore_move_call(:'movers', 'waiting', :today + 4, :'before_at', :'before_by');
select test.assert(
	(select done_at is null and call_result = 'waiting' and follow_up_on = :today + 4
		and called_by = '00000000-0000-0000-0000-000000003962' and called_at = :'before_at'
		from public.move_task where id = :'movers'),
	'the undo finds it waiting, with who called'
);
select public.restore_move_call(:'movers', 'waiting', :today + 4, now(), '00000000-0000-0000-0000-000000003963');
select test.assert((select called_by is null from public.move_task where id = :'movers'),
	'no one outside the household can have called');
select set_config('request.jwt.claims', :'max', false);
select test.assert_raises(format('select public.restore_move_call(%L, null, null, null, null)', :'movers'),
	'move_task_not_found', 'Max cannot undo a call');
select set_config('request.jwt.claims', :'kim', false);

-- Ending the wait keeps the call.
select public.log_move_call(:'movers', null);
select test.assert(
	(select call_result is null and follow_up_on is null and called_at is not null
		from public.move_task where id = :'movers'), 'no longer waiting');
select public.log_move_call(:'movers', 'waiting', :today + 4);

-- The reminder: on the day, once, to both as the task is both's.
reset role;
create function pg_temp.follow_ups() returns bigint language sql as $$
	select count(*) from jsonb_array_elements(public.pending_move_reminders()) r,
		jsonb_array_elements(r -> 'tasks') t
	where (t ->> 'follow_up')::boolean and t ->> 'contact' = 'Flytt & El AB';
$$;
select test.assert(pg_temp.follow_ups() = 0, 'no reminder before the day');
update public.move_task set follow_up_on = :today where id = :'movers';
select test.assert(pg_temp.follow_ups() = 2, 'a reminder to both on the day');
insert into public.move_reminder (task_id, user_id, due_on, lead_days)
	select :'movers', id, :today, 0 from public.profile where email in ('kim396@example.com', 'lo396@example.com');
select test.assert(pg_temp.follow_ups() = 0, 'sent once');
delete from public.move_reminder where task_id = :'movers';
update public.move_task set done_at = now() where id = :'movers';
select test.assert(pg_temp.follow_ups() = 0, 'none for a task that is done');
update public.move_task set done_at = null, follow_up_on = :today - 3 where id = :'movers';
select test.assert(pg_temp.follow_ups() = 0, 'none long after the day');

-- In the data a member downloads.
select set_config('request.jwt.claims', :'kim', false);
set role authenticated;
select test.assert(position('Flytt & El AB' in public.export_my_data()::text) > 0, 'contacts are exported');

-- Gone when no task is about it.
select public.set_move_contact(:'movers', null);
select test.assert((select count(*) = 1 from public.move_contact), 'kept while a task is about it');
select test.assert(
	(select call_result is null and follow_up_on is null and called_at is null
		from public.move_task where id = :'movers'), 'a task waits for no one once its contact is gone');
delete from public.move_task where id = :'electricity';
select test.assert((select count(*) = 0 from public.move_contact), 'gone with its last task');

-- And 90 days after the move.
select public.set_move_contact(:'movers', null, 'Flytt AB', '0812345678');
reset role;
update public.move_plan set move_in_on = :today - 90 where listing_id = '00000000-0000-0000-0396-000000000001';
select public.prune_move_contacts();
select test.assert((select count(*) = 1 from public.move_contact where name = 'Flytt AB'), 'kept for 90 days');
update public.move_plan set move_in_on = :today - 91 where listing_id = '00000000-0000-0000-0396-000000000001';
select public.prune_move_contacts();
select test.assert((select count(*) = 0 from public.move_contact where name = 'Flytt AB'), 'gone after 90 days');
set role authenticated;
select test.assert_raises('select public.prune_move_contacts()', 'permission denied', 'members cannot prune');
reset role;
