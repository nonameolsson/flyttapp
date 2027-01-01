-- Tests for jobs that friends take on the link (spec 7.19, issue #412). Mia has a move;
-- Nora is in another household. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4120a01', 'mia.jobs@example.com'),
	('00000000-0000-0000-0000-0000e4120a02', 'nora.jobs@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4120c01', 'Miahemmet'),
	('00000000-0000-0000-0000-0000e4120c02', 'Norahemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4120c01'
	where id = '00000000-0000-0000-0000-0000e4120a01';
update public.profile set household_id = '00000000-0000-0000-0000-0000e4120c02'
	where id = '00000000-0000-0000-0000-0000e4120a02';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4120b01', '00000000-0000-0000-0000-0000e4120c01', 'Exempelgatan 3', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4120d01', '00000000-0000-0000-0000-0000e4120c01',
		'00000000-0000-0000-0000-0000e4120b01', current_date + 20);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4120a01"}', false);
set role authenticated;
insert into public.move_part (plan_id, kind, day) values
	('00000000-0000-0000-0000-0000e4120d01', 'out', current_date + 20),
	('00000000-0000-0000-0000-0000e4120d01', 'in', current_date + 21);
select id as out_id from public.move_part where kind = 'out' \gset
select id as in_id from public.move_part where kind = 'in' \gset
insert into public.move_job (plan_id, part_id, name, note) values
	('00000000-0000-0000-0000-0000e4120d01', :'out_id', 'Köra', 'Vanlig bil räcker');
insert into public.move_job (plan_id, part_id, name) values
	('00000000-0000-0000-0000-0000e4120d01', :'in_id', 'Laga mat');
select id as drive_id from public.move_job where name = 'Köra' \gset
select id as cook_id from public.move_job where name = 'Laga mat' \gset
select public.open_move_invite('00000000-0000-0000-0000-0000e4120b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4120d01' \gset
select public.save_move_helper('00000000-0000-0000-0000-0000e4120b01', null, 'Bo', array[:'in_id']::uuid[], false, null) as bo_id \gset
select test.assert_raises(
	format('insert into public.move_job (plan_id, part_id, name) values (%L, %L, %L)',
		'00000000-0000-0000-0000-0000e4120d01', :'out_id', 'Ring 19900101-1234'),
	'violates check', 'no personnummer in a job');
select test.assert_raises(
	format('insert into public.move_helper_job (job_id, helper_id, part_id, plan_id) values (%L, %L, %L, %L)',
		:'drive_id', :'bo_id', :'out_id', '00000000-0000-0000-0000-0000e4120d01'),
	'violates foreign key', 'nobody gets a job in a part they do not come to');
select test.assert_raises(
	format('insert into public.move_helper_job (job_id, helper_id, part_id, plan_id) values (%L, %L, %L, %L)',
		:'drive_id', :'bo_id', :'in_id', '00000000-0000-0000-0000-0000e4120d01'),
	'violates foreign key', 'nor by calling it another part');
reset role;

-- Another household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4120a02"}', false);
set role authenticated;
select test.assert((select count(*) from public.move_job) = 0, 'another household sees no jobs');
select test.assert_raises(
	format('insert into public.move_job (plan_id, part_id, name) values (%L, %L, %L)',
		'00000000-0000-0000-0000-0000e4120d01', :'out_id', 'Smyga'),
	'violates foreign key', 'nor adds any');
update public.move_job set name = 'Ändrad';
delete from public.move_job;
select test.assert_raises(
	format('insert into public.move_helper_job (job_id, helper_id, part_id, plan_id) values (%L, %L, %L, %L)',
		:'cook_id', :'bo_id', :'in_id', '00000000-0000-0000-0000-0000e4120d01'),
	'violates foreign key', 'nor gives one away');
reset role;
select test.assert((select count(*) from public.move_job where name in ('Köra', 'Laga mat')) = 2, 'they are as they were');

-- Friends.
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert_raises('select * from public.move_job', 'permission denied', 'the link reads no table');
select test.assert(public.shared_helper_page(:'token', false)::text not like '%Köra%', 'who only looks is told of no jobs');
select test.assert_raises(
	format('select public.take_move_job(%L, %L, %L, true)', :'token', '00000000-0000-4000-8000-000000004121', :'drive_id'),
	'job_gone', 'who has not answered takes no job');
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004121', 'Kim', array[:'out_id']::uuid[], false, null, true);
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004122', 'Lo', array[:'out_id', :'in_id']::uuid[], false, null, true);
select public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004121') -> 'parts' as parts \gset
select test.assert(
	jsonb_array_length(:'parts'::jsonb) = 1 and :'parts'::jsonb -> 0 -> 'jobs' = jsonb_build_array(jsonb_build_object(
		'id', :'drive_id', 'name', 'Köra', 'note', 'Vanlig bil räcker', 'needed', 1, 'mine', false, 'taken', 0, 'who', '[]'::jsonb)),
	'a friend is offered the jobs in the parts they come to');
select test.assert_raises(
	format('select public.take_move_job(%L, %L, %L, true)', :'token', '00000000-0000-4000-8000-000000004121', :'cook_id'),
	'job_gone', 'and none in another');
select public.take_move_job(:'token', '00000000-0000-4000-8000-000000004121', :'drive_id', true);
select public.take_move_job(:'token', '00000000-0000-4000-8000-000000004121', :'drive_id', true);
select test.assert_raises(
	format('select public.take_move_job(%L, %L, %L, true)', :'token', '00000000-0000-4000-8000-000000004122', :'drive_id'),
	'job_full', 'the last place goes to one');
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004122') -> 'parts' -> 0 -> 'jobs' -> 0
		@> '{"taken": 1, "mine": false, "who": []}', 'names are not shown unless the household says so');
reset role;
update public.move_invite set show_names = true where plan_id = '00000000-0000-0000-0000-0000e4120d01';
update public.move_helper set named = true where name = 'Kim' and plan_id = '00000000-0000-0000-0000-0000e4120d01';
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004122') -> 'parts' -> 0 -> 'jobs' -> 0 -> 'who' = '["Kim"]',
	'and then they are');
reset role;

-- The notice: an answer first, then only the jobs.
set role service_role;
select r as told from jsonb_array_elements(public.pending_helper_answers()) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4120d01' \gset
select test.assert(
	:'told'::jsonb -> 'answers' -> 0 @> '{"name": "Kim", "jobs": ["Köra"], "jobs_only": false}'
		or :'told'::jsonb -> 'answers' -> 1 @> '{"name": "Kim", "jobs": ["Köra"], "jobs_only": false}',
	'the notice says what each will do');
insert into public.move_helper_notice (plan_id, user_id, told_until)
	values ((:'told'::jsonb ->> 'plan_id')::uuid, (:'told'::jsonb ->> 'user_id')::uuid, (:'told'::jsonb ->> 'until')::timestamptz);
select test.assert(not exists (select 1 from jsonb_array_elements(public.pending_helper_answers()) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4120d01'), 'once');
reset role;
set role anon;
select public.take_move_job(:'token', '00000000-0000-4000-8000-000000004121', :'drive_id', false);
reset role;
set role service_role;
select test.assert((select r -> 'answers' from jsonb_array_elements(public.pending_helper_answers()) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4120d01') @> '[{"name": "Kim", "jobs": [], "jobs_only": true}]',
	'a job given back is told too');
reset role;

-- A yes is for its day.
set role anon;
select public.take_move_job(:'token', '00000000-0000-4000-8000-000000004121', :'drive_id', true);
reset role;
update public.move_part set day = day + 1 where id = :'out_id';
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004121') -> 'parts' -> 0 -> 'jobs' -> 0
		@> '{"taken": 0, "mine": true}', 'who has not said yes to the new day has the job, but does not count');
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004122') @? '$.parts[*] ? (@.kind == "out" && @.jobs.size() == 0)',
	'nor are they offered any');
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004121', 'Kim', array[:'out_id']::uuid[], false, null);
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004121') -> 'parts' -> 0 -> 'jobs' -> 0
		@> '{"taken": 1, "mine": true}', 'the job is still theirs after a yes');
-- Nor does who can only come when the part is not on, once it has been moved.
reset role;
update public.move_helper_part set stays_until = '11:00' where part_id = :'out_id'
	and helper_id = (select id from public.move_helper where guest_id = '00000000-0000-4000-8000-000000004121');
update public.move_part set starts_at = '10:00', ends_at = '14:00' where id = :'out_id';
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004121') -> 'parts' -> 0 -> 'jobs' -> 0
		@> '{"taken": 1, "mine": true}', 'who is there part of the time counts');
reset role;
update public.move_part set starts_at = '11:00' where id = :'out_id';
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004121') -> 'parts' -> 0 -> 'jobs' -> 0
		@> '{"taken": 0, "mine": true}', 'but not when the part starts as they leave');
-- And free when they can't come.
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004121', 'Kim', '{}', true, null);
reset role;
select test.assert(not exists (select 1 from public.move_helper_job where job_id = :'drive_id'), 'it is free when they do not come');

-- The members give a job, which follows who they gave it to.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4120a01"}', false);
set role authenticated;
insert into public.move_helper_job (job_id, helper_id, part_id, plan_id)
	values (:'cook_id', :'bo_id', :'in_id', '00000000-0000-0000-0000-0000e4120d01');
reset role;
set role anon;
select set_config('request.jwt.claims', '{}', false);
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004123', 'Bo', array[:'in_id']::uuid[], false, null);
reset role;
select id as answer_id from public.move_helper where guest_id = '00000000-0000-4000-8000-000000004123' \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4120a01"}', false);
set role authenticated;
select public.merge_move_helpers(:'answer_id', :'bo_id');
select test.assert((select helper_id from public.move_helper_job where job_id = :'cook_id') = :'answer_id', 'a job follows when two are the same person');
select test.assert(
	public.export_my_data()::text like '%Vanlig bil räcker%' and public.export_my_data() @? '$.**.move_helper[*].jobs[*]',
	'the download has the jobs and who does them');
select public.close_move_invite('00000000-0000-0000-0000-0000e4120b01');
reset role;

-- Closed, and turned off.
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert_raises(
	format('select public.take_move_job(%L, %L, %L, true)', :'token', '00000000-0000-4000-8000-000000004122', :'cook_id'),
	'invite_closed', 'a closed invite takes no jobs');
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004123') -> 'parts' -> 0 -> 'jobs' -> 0 @> '{"mine": true}'
	and public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004122') @? '$.parts[*] ? (@.kind == "in" && @.jobs.size() == 0)',
	'but who has one still sees it, and nobody else');
reset role;
update public.move_invite set open = true where plan_id = '00000000-0000-0000-0000-0000e4120d01';
update public.helper_link set revoked_at = now() where token = :'token';
set role anon;
select test.assert_raises(
	format('select public.take_move_job(%L, %L, %L, true)', :'token', '00000000-0000-4000-8000-000000004122', :'cook_id'),
	'invite_closed', 'nor does a link that is turned off');
reset role;
