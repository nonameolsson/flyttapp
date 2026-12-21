-- Tests for pausing a listing source from Admin > Hämtning (issue #120).

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000fa1', 'pausa-admin@example.com'),
	('00000000-0000-0000-0000-000000000fa2', 'pausa-member@example.com');
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000fa1');

-- A member who is not an admin can neither pause, resume nor read pauses.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa2"}', false);
set role authenticated;
select test.assert_raises(
	'select public.admin_pause_source(''boio'', ''broken'')', 'not_admin',
	'members cannot pause a source'
);
select test.assert_raises(
	'select public.admin_resume_source(''boio'')', 'not_admin', 'members cannot resume a source'
);
select test.assert_raises(
	'select * from public.admin_source_pauses()', 'not_admin', 'members cannot list paused sources'
);
select test.assert_raises(
	'select * from public.source_pause', 'permission denied', 'members cannot read pauses directly'
);
reset role;

set role anon;
select test.assert_raises(
	'select public.admin_pause_source(''boio'')', 'permission denied', 'anon cannot pause a source'
);
reset role;

-- An admin pauses a source, changes its reason, and resumes it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa1"}', false);
set role authenticated;
select public.admin_pause_source('boio', '  Asked us to stop  ');
select public.admin_pause_source('qasa');
select test.assert(
	(select count(*) from public.admin_source_pauses()) = 2,
	'an admin pauses two sources'
);
select test.assert(
	(select reason from public.admin_source_pauses() where source = 'boio') = 'Asked us to stop'
		and (select reason from public.admin_source_pauses() where source = 'qasa') is null,
	'the reason is trimmed, and optional'
);
select public.admin_pause_source('boio', 'Broken markup');
select test.assert(
	(select reason from public.admin_source_pauses() where source = 'boio') = 'Broken markup'
		and (select count(*) from public.admin_source_pauses()) = 2,
	'pausing again changes the reason'
);
select test.assert_raises(
	'select public.admin_pause_source(''  '')', 'invalid_source', 'a source name is required'
);
select public.admin_resume_source('qasa');
select test.assert(
	(select array_agg(source) from public.admin_source_pauses()) = array['boio'],
	'an admin resumes a source'
);
reset role;

-- The fetch reads the pauses with the secret key, and logs a paused run.
-- (ON_ERROR_STOP fails the test if the secret key lacks a grant.)
set role service_role;
select source from public.source_pause;
insert into public.scrape_run (source, keys, skipped) values ('boio', array['simrishamn'], 'paused');
reset role;
select test.assert_raises(
	'insert into public.scrape_run (source, skipped) values (''boio'', ''tired'')', 'violates check',
	'a skipped run names why'
);

-- Clean up, so later tests see no paused source.
delete from public.source_pause;
