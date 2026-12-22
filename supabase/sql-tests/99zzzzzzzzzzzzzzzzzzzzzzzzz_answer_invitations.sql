-- Tests for invitations that wait and can be answered (spec 7.1). Runs in a
-- transaction that is rolled back. All addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

begin;

insert into auth.users (id, email, last_sign_in_at, email_confirmed_at) values
	('00000000-0000-0000-0000-0000000ad101', 'asta.ans@example.com', now(), now()),
	('00000000-0000-0000-0000-0000000ad102', 'bo.ans@example.com', now(), now()),
	('00000000-0000-0000-0000-0000000ad103', 'cilla.ans@example.com', now(), now()),
	('00000000-0000-0000-0000-0000000ad104', 'disa.ans@example.com', now(), now());

set role anon;
select test.assert_raises('select * from public.household_waiting_members()', 'permission denied', 'anon: waiting');
select test.assert_raises('select * from public.my_household_invitation()', 'permission denied', 'anon: mine');
select test.assert_raises(
	'select public.accept_household_invitation(gen_random_uuid())', 'permission denied', 'anon: accept');
select test.assert_raises(
	'select public.decline_household_invitation(gen_random_uuid())', 'permission denied', 'anon: decline');
reset role;

-- Bo has a household of his own; Asta invites him to hers.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad102"}', false);
select public.create_household('Bos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad101"}', false);
select public.create_household('Astas hushåll');
select test.assert(
	public.invite_household_member('bo.ans@example.com') = 'asked', 'Bo is asked, not moved');
select test.assert(
	(select count(*) from public.profile) = 1, 'Bo is not in Asta''s household yet');
select test.assert_raises(
	$$select public.invite_household_member('cilla.ans@example.com')$$, 'household_full',
	'the open invitation holds the seat');
select test.assert(
	not exists (select 1 from public.my_household_invitation()), 'Asta has no invitation of her own');
select set_config('test.invitation', (select id::text from public.household_invitation), false);

-- Someone else can neither see nor answer it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad103"}', false);
select test.assert(not exists (select 1 from public.my_household_invitation()), 'Cilla sees nothing');
select test.assert_raises(
	format('select public.accept_household_invitation(%L)', current_setting('test.invitation')),
	'not_found', 'Cilla cannot accept it');
select test.assert_raises(
	format('select public.decline_household_invitation(%L)', current_setting('test.invitation')),
	'not_found', 'Cilla cannot decline it');

-- Bo sees it, and must agree that his own household is deleted.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad102"}', false);
select test.assert(
	(select household_name = 'Astas hushåll' and deletes_household from public.my_household_invitation()),
	'Bo sees who invites him and that his household would go');
select test.assert_raises(
	format('select public.accept_household_invitation(%L)', current_setting('test.invitation')),
	'last_member', 'Bo has not agreed to delete his household');
select test.assert(
	(select name from public.household) = 'Bos hushåll', 'a refused answer changes nothing');
select public.accept_household_invitation(current_setting('test.invitation')::uuid, true);
select test.assert((select name from public.household) = 'Astas hushåll', 'Bo is in Asta''s household');
select test.assert((select count(*) from public.profile) = 2, 'and sees her');
select test.assert(
	(select left_household_reason is null and onboarded_at is null from public.profile
		where id = '00000000-0000-0000-0000-0000000ad102'),
	'no note about leaving, and the short setup is shown');
select test.assert_raises(
	format('select public.accept_household_invitation(%L, true)', current_setting('test.invitation')),
	'not_found', 'an invitation is accepted once');
reset role;
select test.assert(
	not exists (select 1 from public.household where name = 'Bos hushåll'), 'Bo''s household is gone');

-- Leaving a household with someone in it needs no confirmation, and keeps it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad103"}', false);
select public.create_household('Cillas hushåll');
select public.invite_household_member('bo.ans@example.com');
select set_config('test.invitation', (select id::text from public.household_invitation), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad102"}', false);
select test.assert(
	(select not deletes_household from public.my_household_invitation()), 'Asta stays in the old one');
select public.accept_household_invitation(current_setting('test.invitation')::uuid);
select test.assert((select name from public.household) = 'Cillas hushåll', 'Bo moved to Cilla''s');

-- Declining frees the seat.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad101"}', false);
select test.assert(
	public.invite_household_member('cilla.ans@example.com') = 'asked', 'Asta asks Cilla');
select set_config('test.invitation',
	(select id::text from public.household_invitation where accepted_at is null), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad103"}', false);
select public.decline_household_invitation(current_setting('test.invitation')::uuid);
select test.assert(not exists (select 1 from public.my_household_invitation()), 'the invitation is gone');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad101"}', false);

-- Someone without a household still joins at once.
select test.assert(
	public.invite_household_member('disa.ans@example.com') = 'joined', 'Disa joins at once');
select test.assert(
	not exists (select 1 from public.household_waiting_members()), 'Disa has signed in, so nobody waits');
select public.remove_household_member('00000000-0000-0000-0000-0000000ad104');

-- A new address: the account Supabase makes when it sends the email waits.
select test.assert(
	public.invite_household_member('elis.ans@example.com') = 'invited', 'Elis is new');
reset role;
insert into auth.users (id, email, invited_at)
values ('00000000-0000-0000-0000-0000000ad105', 'elis.ans@example.com', now() - interval '2 days');
set role authenticated;
select test.assert(
	(select user_id = '00000000-0000-0000-0000-0000000ad105' and sent_at < now() - interval '1 day'
		from public.household_waiting_members()),
	'Elis waits in Asta''s household');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad103"}', false);
select test.assert(
	not exists (select 1 from public.household_waiting_members()), 'other households do not see it');
reset role;
update auth.users set last_sign_in_at = now(), email_confirmed_at = now()
where id = '00000000-0000-0000-0000-0000000ad105';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ad101"}', false);
select test.assert(
	not exists (select 1 from public.household_waiting_members()), 'once signed in, Elis no longer waits');
reset role;

rollback;
