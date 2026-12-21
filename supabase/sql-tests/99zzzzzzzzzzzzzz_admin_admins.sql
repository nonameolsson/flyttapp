-- Tests for managing who is an admin (issue #115): listing, adding by email
-- and removing, never the last admin. Runs in a transaction that is rolled
-- back, so the admins the other tests made are left as they were. All
-- addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

begin;

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000b01', 'kim.admin@example.com'),
	('00000000-0000-0000-0000-000000000b02', 'lo.admin@example.com'),
	('00000000-0000-0000-0000-000000000b03', 'max.admin@example.com');

-- Start from one admin, Kim.
delete from public.app_admin;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000b01');

-- Members cannot use the functions.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b02"}', false);
set role authenticated;
select test.assert_raises('select public.admin_admins()', 'not_admin', 'members cannot list admins');
select test.assert_raises(
	$$select public.admin_add_admin('lo.admin@example.com')$$, 'not_admin',
	'members cannot make themselves admins'
);
select test.assert_raises(
	$$select public.admin_remove_admin('00000000-0000-0000-0000-000000000b01')$$, 'not_admin',
	'members cannot remove admins'
);
reset role;

set role anon;
select test.assert_raises('select public.admin_admins()', 'permission denied', 'anon cannot list admins');
reset role;

-- Kim lists the admins and cannot remove the last one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b01"}', false);
set role authenticated;
select test.assert(
	jsonb_array_length(public.admin_admins()) = 1
		and (public.admin_admins() -> 0 ->> 'email') = 'kim.admin@example.com'
		and (public.admin_admins() -> 0 ->> 'is_self')::boolean,
	'Kim is the only admin, marked as herself'
);
select test.assert_raises(
	$$select public.admin_remove_admin('00000000-0000-0000-0000-000000000b01')$$, 'last_admin',
	'the last admin cannot be removed'
);

-- Adding by email, in any case and with spaces.
select test.assert(
	public.admin_add_admin('  LO.Admin@Example.com ') = '00000000-0000-0000-0000-000000000b02',
	'Kim makes Lo an admin by email'
);
select test.assert(jsonb_array_length(public.admin_admins()) = 2, 'there are two admins');
select test.assert_raises(
	$$select public.admin_add_admin('lo.admin@example.com')$$, 'already_admin',
	'an admin cannot be added twice'
);
select test.assert_raises(
	$$select public.admin_add_admin('nobody@example.com')$$, 'account_not_found',
	'an email without an account is refused'
);
select test.assert_raises(
	$$select public.admin_add_admin(null)$$, 'account_not_found',
	'an empty email is refused'
);
select test.assert_raises(
	$$select public.admin_remove_admin('00000000-0000-0000-0000-000000000b03')$$, 'not_found',
	'removing someone who is not an admin is refused'
);

-- Kim removes herself; Lo is left and can no longer be removed.
select public.admin_remove_admin('00000000-0000-0000-0000-000000000b01');
select test.assert(not public.is_admin(), 'Kim is no longer an admin');
select test.assert_raises('select public.admin_admins()', 'not_admin', 'Kim can no longer list admins');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b02"}', false);
set role authenticated;
select test.assert(public.is_admin(), 'Lo is still an admin');
select test.assert_raises(
	$$select public.admin_remove_admin('00000000-0000-0000-0000-000000000b02')$$, 'last_admin',
	'Lo, now the last admin, cannot remove herself'
);
reset role;

select test.assert((select count(*) from public.app_admin) = 1, 'one admin is left');

rollback;
