-- Tests for a landlord's vacancy page (spec 5, 7.10). Runs after
-- 95_landlords.sql, where user a is an admin. All names here are made up.

\set ON_ERROR_STOP on
\set QUIET on

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;

select public.admin_save_landlord(
	'pahitte_fastigheter', 'Påhitte Fastigheter', 'Ystad', 'https://pahitte.example', true,
	'https://pahitte.example/lediga'
);
select test.assert(
	(select vacancy_url from public.landlord where id = 'pahitte_fastigheter')
		= 'https://pahitte.example/lediga',
	'an admin can store a vacancy page on a new landlord'
);

-- The call without a vacancy page (the app before this change) still works.
select public.admin_save_landlord(
	'pahitte_fastigheter', 'Påhitte Fastigheter AB', 'Ystad', 'https://pahitte.example', false
);
select test.assert(
	(select vacancy_url is null and name = 'Påhitte Fastigheter AB'
		from public.landlord where id = 'pahitte_fastigheter'),
	'saving without a vacancy page clears it'
);

select test.assert_raises(
	$$select public.admin_save_landlord('pahitte_fastigheter', 'P', 'Ystad', null, false, 'not a url')$$,
	'check constraint',
	'a vacancy page must be a web address'
);
reset role;

-- Members read it with the rest of the catalog.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.landlord where id = 'pahitte_fastigheter') = 1,
	'members can read the landlord with its vacancy page'
);
select test.assert_raises(
	$$select public.admin_save_landlord('pahitte_fastigheter', 'P', 'Ystad', null, false, null)$$,
	'not_admin',
	'only admins can set a vacancy page'
);
reset role;
