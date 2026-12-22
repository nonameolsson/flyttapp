-- Tests for households, profiles, preferences, invitations and their RLS.
-- Run with scripts/test-db.sh. Any failed assertion stops the run.
-- All people and addresses here are made up.

\set ON_ERROR_STOP on
\set QUIET on

create schema test;
grant usage on schema test to anon, authenticated;

create function test.assert(ok boolean, message text)
returns void
language plpgsql
as $$
begin
	if ok is not true then
		raise exception 'FAILED: %', message;
	end if;
end;
$$;

-- Runs a statement and checks that it fails with the given message.
create function test.assert_raises(statement text, expected text, message text)
returns void
language plpgsql
as $$
begin
	execute statement;
	raise exception 'FAILED: % (no error raised)', message;
exception
	when others then
		if sqlerrm like 'FAILED:%' then
			raise;
		end if;
		if expected is not null and sqlerrm not like '%' || expected || '%' then
			raise exception 'FAILED: % (got "%")', message, sqlerrm;
		end if;
end;
$$;

grant execute on all functions in schema test to anon, authenticated;

-- Made-up users. Alice and Bob end up sharing a household; Carol has her own.
insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000000a', 'Alice@Example.com'),
	('00000000-0000-0000-0000-00000000000c', 'carol@example.com'),
	('00000000-0000-0000-0000-0000000000d0', 'dave@example.com');

-- New users get a profile and default preferences.
select test.assert(
	(select count(*) from public.profile) = 3,
	'a profile is created for every auth user'
);
select test.assert(
	(select email from public.profile where id = '00000000-0000-0000-0000-00000000000a')
		= 'alice@example.com',
	'profile email is stored in lower case'
);
select test.assert(
	(select alert_threshold = 70 and rent_min = 8000 and rent_max = 10000
		and radius_km = 15 and over_budget_pct = 10
		and quiet_hours_start = '22:00' and quiet_hours_end = '07:00'
		from public.user_preferences where user_id = '00000000-0000-0000-0000-00000000000a'),
	'preferences start with the spec defaults'
);

-- Anonymous visitors see nothing.
set role anon;
select test.assert_raises('select * from public.profile', 'permission denied', 'anon cannot read profiles');
select test.assert_raises('select * from public.household', 'permission denied', 'anon cannot read households');
select test.assert_raises(
	'select public.create_household(''x'')', 'permission denied', 'anon cannot create a household'
);
reset role;

-- Alice creates a household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;

select test.assert_raises(
	'insert into public.household (name) values (''sneaky'')',
	'permission denied',
	'households cannot be inserted directly'
);
select test.assert_raises(
	'select public.create_household(''  '')', 'name_required', 'a household needs a name'
);
select public.create_household('Testhushållet');
select test.assert(
	(select count(*) from public.household) = 1,
	'Alice sees her new household'
);
select test.assert_raises(
	'select public.create_household(''Second'')',
	'already_in_household',
	'a user can create only one household'
);
select test.assert_raises(
	'select public.invite_household_member(''not-an-email'')', 'invalid_email', 'invalid email is refused'
);
select test.assert_raises(
	'select public.invite_household_member(''ALICE@example.com'')',
	'already_member',
	'you cannot invite yourself'
);
select test.assert_raises(
	'update public.profile set household_id = null where id = auth.uid()',
	'permission denied',
	'users cannot change their household directly'
);
update public.profile set display_name = 'Alice', language = 'en' where id = auth.uid();
update public.user_preferences set alert_threshold = 80, weight_price = 9 where user_id = auth.uid();
select test.assert(
	(select alert_threshold from public.user_preferences) = 80,
	'Alice can change her own preferences'
);
select test.assert_raises(
	'update public.user_preferences set alert_threshold = 101',
	'check constraint',
	'alert threshold stays within 0-100'
);

-- Alice invites Bob, who has no account yet.
select test.assert(
	public.invite_household_member(' Bob@Example.com ') = 'invited',
	'inviting a new address returns invited'
);
select test.assert(
	(select count(*) from public.household_invitation where accepted_at is null) = 1,
	'Alice sees the open invitation'
);
select test.assert_raises(
	'select public.invite_household_member(''dave@example.com'')',
	'household_full',
	'a household holds at most two people, open invitations included'
);
reset role;

-- Carol, in another household, cannot see Alice's data or steal the invitation.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select public.create_household('Carols hushåll');
select test.assert(
	(select count(*) from public.household) = 1
		and (select name from public.household) = 'Carols hushåll',
	'Carol sees only her own household'
);
select test.assert(
	(select count(*) from public.profile) = 1,
	'Carol sees only her own profile'
);
select test.assert(
	(select count(*) from public.user_preferences) = 1,
	'Carol sees only her own preferences'
);
select test.assert(
	(select count(*) from public.household_invitation) = 0,
	'Carol cannot see Alice''s invitations'
);
select test.assert_raises(
	'select public.invite_household_member(''bob@example.com'')',
	'already_invited',
	'an address can have only one open invitation'
);
update public.household set name = 'hacked' where name = 'Testhushållet';
delete from public.household_invitation;
reset role;
select test.assert(
	(select count(*) from public.household where name = 'Testhushållet') = 1,
	'Carol cannot rename Alice''s household'
);
select test.assert(
	(select count(*) from public.household_invitation where email = 'bob@example.com') = 1,
	'Carol cannot cancel Alice''s invitation'
);

-- Bob's account is created (for example by the invitation email): he joins Alice's household.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000b', 'bob@example.com');
select test.assert(
	(select p.household_id = h.id from public.profile p, public.household h
		where p.id = '00000000-0000-0000-0000-00000000000b' and h.name = 'Testhushållet'),
	'an invited user joins the household when the account is created'
);
select test.assert(
	(select accepted_at is not null from public.household_invitation where email = 'bob@example.com'),
	'the invitation is marked accepted'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.profile) = 2,
	'Bob sees both household members'
);
select test.assert(
	(select count(*) from public.user_preferences) = 1
		and (select alert_threshold from public.user_preferences) = 70,
	'Bob sees only his own preferences, not Alice''s'
);
update public.profile set display_name = 'Mallory' where email = 'alice@example.com';
update public.user_preferences set alert_threshold = 1
	where user_id = '00000000-0000-0000-0000-00000000000a';
delete from public.household_invitation where email = 'bob@example.com';
reset role;
select test.assert(
	(select display_name from public.profile where email = 'alice@example.com') = 'Alice',
	'Bob cannot edit Alice''s profile'
);
select test.assert(
	(select alert_threshold from public.user_preferences
		where user_id = '00000000-0000-0000-0000-00000000000a') = 80,
	'Bob cannot edit Alice''s preferences'
);
select test.assert(
	(select count(*) from public.household_invitation where email = 'bob@example.com') = 1,
	'accepted invitations cannot be deleted'
);

-- Inviting someone who already has an account and no household adds them at once.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	public.invite_household_member('dave@example.com') = 'joined',
	'an existing user without a household joins at once'
);
select test.assert(
	(select count(*) from public.profile) = 2,
	'Carol now sees Dave'
);
select test.assert_raises(
	'select public.invite_household_member(''bob@example.com'')',
	'household_full',
	'a member of another household cannot be invited into a full one'
);
reset role;

-- Email changes are copied to the profile.
update auth.users set email = 'Dave.New@example.com' where id = '00000000-0000-0000-0000-0000000000d0';
select test.assert(
	(select email from public.profile where id = '00000000-0000-0000-0000-0000000000d0')
		= 'dave.new@example.com',
	'email changes are copied to the profile'
);

-- Deleting a user removes their profile and preferences.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d0';
select test.assert(
	not exists (select 1 from public.user_preferences
		where user_id = '00000000-0000-0000-0000-0000000000d0'),
	'deleting a user removes their profile and preferences'
);


