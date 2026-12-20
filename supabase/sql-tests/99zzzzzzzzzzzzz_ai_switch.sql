-- Tests for the AI off switch and the admin AI numbers.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000901', 'gus@example.com'),
	('00000000-0000-0000-0000-000000000902', 'hel@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000901"}', false);
set role authenticated;
select public.create_household('Gus hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000902"}', false);
select public.create_household('Hels hushåll');
reset role;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000901');

select test.assert(public.ai_switched_on(), 'AI is on by default');

-- A member who is not an admin can read the switch but not change it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000902"}', false);
set role authenticated;
select test.assert(public.ai_switched_on(), 'members can read the switch');
select test.assert_raises(
	'select public.admin_set_ai_enabled(false)', 'not_admin', 'members cannot turn AI off'
);
select test.assert_raises(
	'select public.admin_ai_overview()', 'not_admin', 'members cannot read the AI numbers'
);
select test.assert_raises(
	'select * from public.app_setting', 'permission denied', 'members cannot read settings directly'
);
reset role;

set role anon;
select test.assert_raises(
	'select public.ai_switched_on()', 'permission denied', 'anon cannot read the switch'
);
reset role;

-- An admin turns AI off and on, and reads the numbers.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000901"}', false);
set role authenticated;
select public.admin_set_ai_enabled(false);
select test.assert(not public.ai_switched_on(), 'an admin turns AI off');
select test.assert(
	(public.admin_ai_overview() ->> 'enabled')::boolean = false
		and (public.admin_ai_overview() ? 'pending')
		and (public.admin_ai_overview() ? 'summaries_24h'),
	'the AI numbers show the switch and counts'
);
select public.admin_set_ai_enabled(true);
select test.assert(public.ai_switched_on(), 'an admin turns AI back on');
reset role;
