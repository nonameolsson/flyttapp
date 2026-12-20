-- Tests for the hourly run's stage log (issue #118): only admins read it,
-- only the server writes it.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000801', 'fia@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000801"}', false);
set role authenticated;
select public.create_household('Fias hushåll');
reset role;

set role service_role;
insert into public.job_run (run_id, stage, started_at, finished_at, counts, errors) values
	('00000000-0000-0000-0000-00000000b801', 'alerts', now(), now(), '{"sent": 2}', null),
	('00000000-0000-0000-0000-00000000b801', 'summaries', now(), now(), '{}', 'timeout');
select test.assert_raises(
	$$insert into public.job_run (run_id, stage, started_at, finished_at)
		values (gen_random_uuid(), 'fetch', now(), now())$$,
	'job_run_stage_check',
	'only known stages are recorded'
);
reset role;

set role anon;
select test.assert_raises('select * from public.job_run', 'permission denied', 'anon cannot read job runs');
reset role;

set role authenticated;
select test.assert(
	(select count(*) from public.job_run) = 0,
	'a member who is not an admin sees no job runs'
);
select test.assert_raises(
	$$insert into public.job_run (run_id, stage, started_at, finished_at)
		values (gen_random_uuid(), 'alerts', now(), now())$$,
	'permission denied',
	'members cannot write job runs'
);
reset role;

insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000801');
set role authenticated;
select test.assert(
	(select count(*) from public.job_run where run_id = '00000000-0000-0000-0000-00000000b801') = 2,
	'an admin reads job runs'
);
reset role;
