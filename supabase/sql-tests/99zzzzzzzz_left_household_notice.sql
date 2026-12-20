-- Tests for telling people when someone is removed or leaves the household
-- (spec 7.1). Uses its own made-up people so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000501', 'nora@example.com'),
	('00000000-0000-0000-0000-000000000502', 'otto@example.com'),
	('00000000-0000-0000-0000-000000000503', 'pia@example.com');
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000503');

-- Nora creates a household and adds Otto; Nora removes Otto.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000501"}', false);
set role authenticated;
select public.create_household('Noras hushåll');
select public.invite_household_member('otto@example.com');
select public.remove_household_member('00000000-0000-0000-0000-000000000502');
reset role;

select test.assert(
	(select left_household_reason = 'removed' and left_household_name = 'Noras hushåll'
		and left_household_at is not null
		from public.profile where id = '00000000-0000-0000-0000-000000000502'),
	'a removed member''s profile says which household and why'
);
select test.assert(
	(select left_household_reason is null from public.profile
		where id = '00000000-0000-0000-0000-000000000501'),
	'the member who removed them has no note'
);
select test.assert(
	not exists (select 1 from public.notification where kind = 'member_left'),
	'removing someone notifies no one'
);

-- Otto reads his own note, but cannot change it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000502"}', false);
set role authenticated;
select test.assert(
	(select left_household_reason = 'removed' from public.profile where id = auth.uid()),
	'the removed person can read their own note'
);
select test.assert_raises(
	$$update public.profile set left_household_reason = null where id = auth.uid()$$,
	'permission denied',
	'a member cannot clear the note themselves'
);
select test.assert_raises(
	$$update public.profile set left_household_name = 'Annat' where id = auth.uid()$$,
	'permission denied',
	'a member cannot set the household name themselves'
);

-- Nora adds Otto back: joining clears his note.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000501"}', false);
select public.invite_household_member('otto@example.com');
reset role;
select test.assert(
	(select left_household_reason is null and left_household_name is null
		and left_household_at is null
		from public.profile where id = '00000000-0000-0000-0000-000000000502'),
	'being added to a household clears the note'
);

-- Otto leaves: his note says so, and Nora gets one notification.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000502"}', false);
set role authenticated;
select public.leave_household();
reset role;
select test.assert(
	(select left_household_reason = 'left' and left_household_name = 'Noras hushåll'
		from public.profile where id = '00000000-0000-0000-0000-000000000502'),
	'leaving is noted on the leaver''s profile'
);
-- The app writes the stayer's notification after leave_household(); the
-- table accepts the new kind for that.
insert into public.notification (user_id, kind, title, body, url)
values ('00000000-0000-0000-0000-000000000501', 'member_left', 'Otto har lämnat hushållet', '',
	'/settings/household');
select test.assert(
	(select count(*) from public.notification
		where kind = 'member_left' and user_id = '00000000-0000-0000-0000-000000000501') = 1,
	'a member_left notification can be stored for the stayer'
);

-- Creating a household of his own clears Otto's note.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000502"}', false);
set role authenticated;
select public.create_household('Ottos hushåll');
reset role;
select test.assert(
	(select left_household_reason is null from public.profile
		where id = '00000000-0000-0000-0000-000000000502'),
	'creating a household clears the note'
);

-- Nora, now alone, deletes her household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000501"}', false);
set role authenticated;
select public.leave_household(true);
reset role;
select test.assert(
	(select left_household_reason = 'deleted' and left_household_name = 'Noras hushåll'
		from public.profile where id = '00000000-0000-0000-0000-000000000501'),
	'the last member''s profile says the household was deleted'
);

-- An admin starts a household for Nora: that clears her note too.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000503"}', false);
set role authenticated;
select test.assert(
	public.admin_create_household('Nytt för Nora', 'nora@example.com') ->> 'result' = 'joined',
	'an admin adds Nora to a new household'
);
reset role;
select test.assert(
	(select left_household_reason is null from public.profile
		where id = '00000000-0000-0000-0000-000000000501'),
	'being added by an admin clears the note'
);
