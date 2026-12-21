-- Tests for waiting invitations in admin (issue #116): listing open rows and
-- members who never signed in, and cancelling either. Runs in a transaction
-- that is rolled back. All addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

begin;

-- Nora is the admin; Otto is a member of her household who has signed in.
insert into auth.users (id, email, last_sign_in_at, email_confirmed_at) values
	('00000000-0000-0000-0000-000000000c01', 'nora.inv@example.com', now(), now()),
	('00000000-0000-0000-0000-000000000c02', 'otto.inv@example.com', now(), now());
delete from public.app_admin;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000c01');

-- A household with an open invitation row (the email never went out).
insert into public.household (id, name)
values ('00000000-0000-0000-0000-000000000c10', 'Väntande hushåll');
insert into public.household_invitation (household_id, email, created_at)
values ('00000000-0000-0000-0000-000000000c10', 'rut.inv@example.com', now() - interval '9 days');

-- Pia was invited to Otto's household: the account exists, she never signed in.
insert into public.household (id, name)
values ('00000000-0000-0000-0000-000000000c11', 'Ottos hushåll');
update public.profile set household_id = '00000000-0000-0000-0000-000000000c11'
where id = '00000000-0000-0000-0000-000000000c02';
insert into public.household_invitation (household_id, email)
values ('00000000-0000-0000-0000-000000000c11', 'pia.inv@example.com');
insert into auth.users (id, email, invited_at)
values ('00000000-0000-0000-0000-000000000c03', 'pia.inv@example.com', now() - interval '2 days');

select test.assert(
	(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000c03')
		= '00000000-0000-0000-0000-000000000c11',
	'creating Pia''s account put her in Otto''s household'
);

-- Members cannot use the functions.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c02"}', false);
set role authenticated;
select test.assert_raises('select public.admin_invitations()', 'not_admin', 'members cannot list invitations');
select test.assert_raises(
	$$select public.admin_cancel_invitation('pia.inv@example.com')$$, 'not_admin',
	'members cannot cancel invitations'
);
reset role;

set role anon;
select test.assert_raises('select public.admin_invitations()', 'permission denied', 'anon cannot list invitations');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c01"}', false);
set role authenticated;

create temp view mine as
	select * from jsonb_array_elements(public.admin_invitations()) w
	where w ->> 'email' like '%.inv@example.com';

select test.assert(
	(select count(*) from mine) = 2,
	'two invitations wait: Rut''s row and Pia''s account, not Nora or Otto'
);
select test.assert(
	exists (
		select 1 from mine where value @> jsonb_build_object(
			'email', 'rut.inv@example.com', 'kind', 'invitation',
			'household_id', '00000000-0000-0000-0000-000000000c10'
		) and value -> 'user_id' = 'null'::jsonb
	),
	'Rut waits as an open invitation row'
);
select test.assert(
	exists (
		select 1 from mine where value @> jsonb_build_object(
			'email', 'pia.inv@example.com', 'kind', 'account',
			'household_id', '00000000-0000-0000-0000-000000000c11',
			'user_id', '00000000-0000-0000-0000-000000000c03'
		) and (value ->> 'sent_at')::timestamptz < now() - interval '1 day'
	),
	'Pia waits as an unused account, sent when she was invited'
);
select test.assert(
	(select value ->> 'email' from mine order by (value ->> 'sent_at')::timestamptz limit 1)
		= 'rut.inv@example.com',
	'the oldest invitation comes first'
);

-- Cancelling.
select test.assert(
	public.admin_cancel_invitation(' RUT.inv@example.com ') = '{"result": "deleted"}'::jsonb,
	'Rut''s open row is deleted, whatever the case and spaces'
);
select test.assert(
	not exists (select 1 from public.household_invitation where email = 'rut.inv@example.com'),
	'Rut''s row is gone'
);
select test.assert(
	public.admin_cancel_invitation('pia.inv@example.com')
		= '{"result": "account", "user_id": "00000000-0000-0000-0000-000000000c03"}'::jsonb,
	'for Pia the app is told which unused account to delete'
);
select test.assert_raises(
	$$select public.admin_cancel_invitation('otto.inv@example.com')$$, 'not_found',
	'a member who has signed in is not an invitation'
);
select test.assert_raises(
	$$select public.admin_cancel_invitation('nobody@example.com')$$, 'not_found',
	'an unknown address is not_found'
);
reset role;

-- Once Pia signs in, she no longer waits.
update auth.users set last_sign_in_at = now(), email_confirmed_at = now()
where id = '00000000-0000-0000-0000-000000000c03';
set role authenticated;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.admin_invitations()) w
		where w ->> 'email' = 'pia.inv@example.com'
	),
	'a member who has signed in is not listed'
);
reset role;

rollback;
