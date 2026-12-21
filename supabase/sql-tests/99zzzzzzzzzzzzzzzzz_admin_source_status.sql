-- Tests for each source's status on Admin > Hämtning.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000fb1', 'status-admin@example.com'),
	('00000000-0000-0000-0000-000000000fb2', 'status-member@example.com');
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000fb1');

-- Made-up source names, so runs logged by other tests do not count.
insert into public.scrape_run (source, started_at, found, new, errors, skipped) values
	-- Worked, then failed twice, with a busy skip in between.
	('test_flaky', '2026-12-01 10:07+00', 3, 0, null, null),
	('test_flaky', '2026-12-01 11:07+00', null, null, 'Saving failed: unknown_source', null),
	('test_flaky', '2026-12-01 12:07+00', null, null, null, 'busy'),
	('test_flaky', '2026-12-01 13:07+00', null, null, 'Saving failed: unknown_source', null),
	-- Failed, then worked again.
	('test_mended', '2026-12-01 11:07+00', null, null, 'HTTP 500', null),
	('test_mended', '2026-12-01 12:07+00', 2, 1, null, null),
	-- Never worked.
	('test_broken', '2026-12-01 12:07+00', null, null, 'HTTP 403', null),
	('test_broken', '2026-12-01 13:07+00', null, null, 'HTTP 403', null),
	-- Only paused so far.
	('test_paused', '2026-12-01 13:07+00', null, null, null, 'paused');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fb2"}', false);
set role authenticated;
select test.assert_raises(
	'select * from public.admin_source_status()', 'not_admin', 'members cannot read source status'
);
reset role;

set role anon;
select test.assert_raises(
	'select * from public.admin_source_status()', 'permission denied',
	'anon cannot read source status'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fb1"}', false);
set role authenticated;
select test.assert(
	(select row(last_error, last_ok_at, failures_in_row, failing_since)::text
		from public.admin_source_status() where source = 'test_flaky')
	= row('Saving failed: unknown_source', '2026-12-01 10:07+00'::timestamptz, 2,
		'2026-12-01 11:07+00'::timestamptz)::text,
	'a failing source: its last success, and two failures in a row past a skipped run'
);
select test.assert(
	(select row(last_error, last_ok_at, failures_in_row, failing_since)::text
		from public.admin_source_status() where source = 'test_mended')
	= row(null::text, '2026-12-01 12:07+00'::timestamptz, 0, null::timestamptz)::text,
	'a source that worked again has no failures in a row'
);
select test.assert(
	(select row(last_ok_at, failures_in_row, failing_since)::text
		from public.admin_source_status() where source = 'test_broken')
	= row(null::timestamptz, 2, '2026-12-01 12:07+00'::timestamptz)::text,
	'a source that never worked counts every failure'
);
select test.assert(
	not exists (select 1 from public.admin_source_status() where source = 'test_paused'),
	'a source with only skipped runs has no status yet'
);
reset role;

delete from public.scrape_run where source like 'test\_%';
