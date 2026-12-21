-- Tests for the first-run setup wizard's mark (spec 7.1). Uses its own
-- made-up people so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000951', 'vera@example.com'),
	('00000000-0000-0000-0000-000000000952', 'wim@example.com');

select test.assert(
	(select onboarded_at is null from public.profile where id = '00000000-0000-0000-0000-000000000951'),
	'a new account starts without the wizard done'
);

-- Vera creates a household, finishes the wizard, and invites Wim, who has an account.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000951"}', false);
set role authenticated;
select public.create_household('Veras hushåll');
reset role;
select test.assert(
	(select onboarded_at is null from public.profile where id = '00000000-0000-0000-0000-000000000951'),
	'creating a household leaves the wizard to do'
);
set role authenticated;
update public.profile set onboarded_at = now() where id = auth.uid();
select public.invite_household_member('wim@example.com');
reset role;
select test.assert(
	(select onboarded_at is not null from public.profile where id = '00000000-0000-0000-0000-000000000951'),
	'a member marks their own wizard as done'
);

-- Wim marks their own wizard as done, then tries Vera's mark.
update public.profile set onboarded_at = now() where id = '00000000-0000-0000-0000-000000000952';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000952"}', false);
set role authenticated;
update public.profile set onboarded_at = null where id = '00000000-0000-0000-0000-000000000951';
reset role;
select test.assert(
	(select onboarded_at is not null from public.profile where id = '00000000-0000-0000-0000-000000000951'),
	'a member cannot change the other member''s mark'
);

-- Wim leaves and is invited back: joining shows the wizard again.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000952"}', false);
set role authenticated;
select public.leave_household();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000951"}', false);
select public.invite_household_member('wim@example.com');
reset role;
select test.assert(
	(select onboarded_at is null from public.profile where id = '00000000-0000-0000-0000-000000000952'),
	'joining a household shows the wizard again'
);

-- Vera asks to see the wizard again: she clears her own mark.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000951"}', false);
set role authenticated;
update public.profile set onboarded_at = null where id = auth.uid();
reset role;
select test.assert(
	(select onboarded_at is null and household_id is not null
		from public.profile where id = '00000000-0000-0000-0000-000000000951'),
	'a member can show the wizard to themselves again and keeps the household'
);
