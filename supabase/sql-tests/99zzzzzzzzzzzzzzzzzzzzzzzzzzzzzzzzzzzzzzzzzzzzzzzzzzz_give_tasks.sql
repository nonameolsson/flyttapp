-- Tests for giving a moving task to the other member, and who ticked one (spec
-- 7.19, 7.4, issue #397). Kim and Lo share a household, Max has another.

\set ON_ERROR_STOP on
\set QUIET on
\set today '((now() at time zone ''Europe/Stockholm'')::date)'
\set kim '{"sub":"00000000-0000-0000-0000-000000003971"}'
\set lo '{"sub":"00000000-0000-0000-0000-000000003972"}'
\set max '{"sub":"00000000-0000-0000-0000-000000003973"}'
\set kimid '''00000000-0000-0000-0000-000000003971'''
\set loid '''00000000-0000-0000-0000-000000003972'''

insert into auth.users (id, email) values
	(:kimid, 'kim397@example.com'), (:loid, 'lo397@example.com'),
	('00000000-0000-0000-0000-000000003973', 'max397@example.com');

select set_config('request.jwt.claims', :'max', false);
set role authenticated;
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', :'kim', false);
select public.create_household('Kims hushåll');
select public.invite_household_member('lo397@example.com');
reset role;
update public.profile set display_name = 'Kim' where id = :kimid;
insert into public.listing (id, household_id, title, address, created_by)
select '00000000-0000-0000-0397-000000000001', household_id, 'Påhittad tvåa', 'Exempelgatan 1', id
	from public.profile where id = :kimid;
set role authenticated;
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0397-000000000001', 'signed');
select public.create_move_plan(
	'00000000-0000-0000-0397-000000000001', :today + 60,
	jsonb_build_array(
		jsonb_build_object('kind', 'movers', 'due_on', :today + 20, 'assignee_id', :loid),
		jsonb_build_object('kind', 'mail', 'due_on', :today + 21)
	)
) as plan \gset
select id as movers from public.move_task where kind = 'movers' \gset
select id as mail from public.move_task where kind = 'mail' \gset
reset role;

-- What a member is told of, once it has settled.
create function pg_temp.settle() returns void language sql as
	$$ update public.move_task_notice set created_at = created_at - interval '31 seconds' $$;
create function pg_temp.told() returns bigint language sql as
	$$ select coalesce(sum(jsonb_array_length(r -> 'items')), 0)
		from jsonb_array_elements(public.pending_move_task_notices()) r $$;

select test.assert((select count(*) = 0 from public.move_task_notice), 'a new plan tells no one');

-- Three in a row wait for each other.
set role authenticated;
update public.move_task set assignee_id = :loid where id = :'mail';
insert into public.move_task (plan_id, title, assignee_id) values (:'plan', 'Ring Telia', :loid);
reset role;
select pg_temp.settle();
set role authenticated;
insert into public.move_task (plan_id, title, assignee_id) values (:'plan', 'Boka hiss', :loid);
insert into public.move_task (plan_id, title, assignee_id) values (:'plan', 'Min egen', :kimid);
reset role;
select test.assert(pg_temp.told() = 0, 'nothing is told while tasks are still being given');
select pg_temp.settle();
select test.assert(pg_temp.told() = 3, 'then all three at once, and never one''s own');
select test.assert(
	(select r ->> 'user_id' = :loid and r #>> '{items,0,other_name}' = 'Kim'
		and r #>> '{items,0,task,kind}' = 'mail'
		from jsonb_array_elements(public.pending_move_task_notices(:'plan')) r),
	'to the one who was given them, with who gave them'
);
select test.assert(public.pending_move_task_notices(gen_random_uuid()) = '[]', 'one plan at a time');

-- Taken back, done and removed tasks are not told.
set role authenticated;
update public.move_task set assignee_id = null where id = :'mail';
update public.move_task set done_at = now() where title = 'Ring Telia';
delete from public.move_task where title = 'Boka hiss';
reset role;
select test.assert((select count(*) = 0 from public.move_task_notice), 'taken back, nothing is left to tell');

-- Taking a task, or handing one back, tells no one.
select set_config('request.jwt.claims', :'lo', false);
set role authenticated;
update public.move_task set assignee_id = :loid where id = :'mail';
update public.move_task set assignee_id = null where id = :'movers';
update public.move_task set note = 'Klockan nio' where id = :'mail';
reset role;
select test.assert((select count(*) = 0 from public.move_task_notice), 'taking and handing back is quiet');

-- Who ticked it: the first one, until the tick is taken back.
set role authenticated;
update public.move_task set done_at = now() where id = :'movers';
select set_config('request.jwt.claims', :'kim', false);
update public.move_task set done_at = now() + interval '1 minute' where id = :'movers';
select test.assert((select done_by = :loid and done_at <= now() from public.move_task where id = :'movers'),
	'the first tick counts');
update public.move_task set done_at = null where id = :'movers';
select test.assert((select done_by is null from public.move_task where id = :'movers'), 'an open task is done by no one');
update public.move_task set done_at = now() where id = :'movers';
select test.assert((select done_by = :kimid from public.move_task where id = :'movers'), 'ticked anew by another');
select test.assert_raises(
	format('update public.move_task set done_by = %L where id = %L', :loid, :'movers'),
	'permission denied', 'nobody ticks in another''s name'
);
select test.assert(position('"done_by"' in public.export_my_data()::text) > 0, 'who ticked it is exported');

-- Members never reach the queue, and another household none of it.
select test.assert_raises('select * from public.move_task_notice', 'permission denied', 'the queue is the server''s');
select test.assert_raises('select public.pending_move_task_notices()', 'permission denied', 'so is what is told');
select set_config('request.jwt.claims', :'max', false);
update public.move_task set assignee_id = null, done_at = null;
select set_config('request.jwt.claims', :'kim', false);
select test.assert((select done_by = :kimid from public.move_task where id = :'movers'), 'Max changes nothing');
reset role;
