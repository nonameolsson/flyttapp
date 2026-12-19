-- Tests for removing a member and leaving a household (spec 7.1).
-- Uses its own made-up people so the earlier files' households stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000101', 'gina@example.com'),
	('00000000-0000-0000-0000-000000000102', 'hugo@example.com'),
	('00000000-0000-0000-0000-000000000103', 'ines@example.com');

-- Anonymous visitors cannot call either function.
set role anon;
select test.assert_raises(
	'select public.leave_household()', 'permission denied', 'anon cannot leave a household'
);
select test.assert_raises(
	$$select public.remove_household_member('00000000-0000-0000-0000-000000000101')$$,
	'permission denied',
	'anon cannot remove a member'
);
reset role;

-- Gina creates a household and invites Hugo, who already has an account.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000101"}', false);
set role authenticated;
select test.assert_raises('select public.leave_household()', 'no_household', 'no household to leave');
select public.create_household('Ginas hushåll');
select test.assert(
	public.invite_household_member('hugo@example.com') = 'joined', 'Hugo joins at once'
);
insert into public.listing (address, created_by) values ('Leavegatan 1', auth.uid());
insert into public.finance_profile (user_id, monthly_income)
values ('00000000-0000-0000-0000-000000000101', 30000),
	('00000000-0000-0000-0000-000000000102', 28000);
reset role;
insert into public.alert (listing_id, user_id, score)
select id, '00000000-0000-0000-0000-000000000102', 80 from public.listing
	where address = 'Leavegatan 1';

-- Removing yourself, or someone outside the household, is refused.
set role authenticated;
select test.assert_raises(
	$$select public.remove_household_member('00000000-0000-0000-0000-000000000101')$$,
	'cannot_remove_self',
	'a member cannot remove themselves'
);
select test.assert_raises(
	$$select public.remove_household_member('00000000-0000-0000-0000-000000000103')$$,
	'not_found',
	'someone outside the household cannot be removed'
);

-- Gina removes Hugo.
select public.remove_household_member('00000000-0000-0000-0000-000000000102');
select test.assert(
	(select count(*) from public.profile) = 1, 'Gina no longer sees Hugo'
);
select test.assert(
	(select count(*) from public.finance_profile) = 1, 'Hugo''s finance profile is gone'
);
select test.assert(
	(select count(*) from public.listing where address = 'Leavegatan 1') = 1,
	'the household keeps its listings'
);
reset role;
select test.assert(
	(select household_id is null from public.profile
		where id = '00000000-0000-0000-0000-000000000102'),
	'Hugo has no household afterwards'
);
select test.assert(
	not exists (select 1 from public.alert where user_id = '00000000-0000-0000-0000-000000000102'),
	'Hugo''s alerts about the household''s listings are gone'
);
select test.assert(
	exists (select 1 from public.user_preferences
		where user_id = '00000000-0000-0000-0000-000000000102'),
	'Hugo keeps his personal settings'
);

-- Hugo can start over with a household of his own, and see nothing of Gina's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000102"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing) = 0, 'Hugo sees none of the old household''s listings'
);
select public.create_household('Hugos hushåll');
insert into public.finance_profile (user_id, monthly_income)
values ('00000000-0000-0000-0000-000000000102', 28000);
select test.assert(
	(select count(*) from public.finance_profile) = 1, 'Hugo can fill in finances again'
);
reset role;

-- Gina invites Ines (who has an account), and Ines leaves herself.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000101"}', false);
set role authenticated;
select public.invite_household_member('ines@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000103"}', false);
select test.assert(public.leave_household() = 'left', 'Ines leaves the household');
select test.assert(
	(select household_id is null from public.profile where id = auth.uid()),
	'Ines has no household afterwards'
);

-- Gina is now alone: leaving needs the household to be deleted, and says so.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000101"}', false);
select public.invite_household_member('pending@example.com');
select test.assert_raises(
	'select public.leave_household()', 'last_member', 'the last member is asked to confirm'
);
select test.assert(
	(select count(*) from public.listing where address = 'Leavegatan 1') = 1,
	'nothing is deleted without confirmation'
);
select test.assert(public.leave_household(true) = 'deleted', 'the last member deletes and leaves');
reset role;
select test.assert(
	not exists (select 1 from public.household where name = 'Ginas hushåll'),
	'the household is deleted'
);
select test.assert(
	not exists (select 1 from public.listing where address = 'Leavegatan 1'),
	'its listings go with it'
);
select test.assert(
	not exists (select 1 from public.household_invitation where email = 'pending@example.com'),
	'its open invitations go with it'
);
select test.assert(
	exists (select 1 from public.household where name = 'Hugos hushåll'),
	'other households are untouched'
);
