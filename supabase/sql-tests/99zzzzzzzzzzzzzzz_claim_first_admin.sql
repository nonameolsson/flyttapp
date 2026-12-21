-- Tests for claiming the first admin (FIRST_ADMIN_EMAIL). Runs in a
-- transaction that is rolled back, so other tests' admins stay. All
-- addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

begin;

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000c01', 'nova.first@example.com'),
	('00000000-0000-0000-0000-000000000c02', 'otto.first@example.com');
delete from public.app_admin;

-- Members cannot call it, not even for themselves.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c01"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.claim_first_admin('00000000-0000-0000-0000-000000000c01')$$,
	'permission denied',
	'members cannot claim the first admin'
);
reset role;
set role anon;
select test.assert_raises(
	$$select public.claim_first_admin('00000000-0000-0000-0000-000000000c01')$$,
	'permission denied',
	'anon cannot claim the first admin'
);
reset role;

set role service_role;
select test.assert(
	not public.claim_first_admin(gen_random_uuid()),
	'an unknown user is not made an admin'
);
select test.assert(
	public.claim_first_admin('00000000-0000-0000-0000-000000000c01'),
	'with no admins, the server makes Nova the first admin'
);
select test.assert(
	not public.claim_first_admin('00000000-0000-0000-0000-000000000c02'),
	'once an admin exists, nobody else is made one'
);
select test.assert(
	not public.claim_first_admin('00000000-0000-0000-0000-000000000c01'),
	'claiming again changes nothing'
);
reset role;

select test.assert(
	(select array_agg(user_id) from public.app_admin) = array['00000000-0000-0000-0000-000000000c01'::uuid],
	'Nova is the only admin'
);

rollback;
