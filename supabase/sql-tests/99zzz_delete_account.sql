-- Tests for deleting an account (spec 7.1, 10). The app first calls
-- leave_household() as the user, then deletes the auth user with the admin
-- API; these tests check what that removes and what stays.
-- Uses its own made-up people so the earlier files' households stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000201', 'jana@example.com'),
	('00000000-0000-0000-0000-000000000202', 'karl@example.com');

-- Jana creates a household, Karl joins, and both leave traces in it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000201"}', false);
set role authenticated;
select public.create_household('Janas hushåll');
select public.invite_household_member('karl@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000202"}', false);
insert into public.listing (address, created_by) values ('Raderagatan 1', auth.uid());
insert into public.listing_note (listing_id, body)
select id, 'Fin balkong' from public.listing where address = 'Raderagatan 1';
insert into public.listing_status (listing_id, status)
select id, 'saved' from public.listing where address = 'Raderagatan 1';
insert into public.finance_profile (user_id, monthly_income)
values ('00000000-0000-0000-0000-000000000202', 25000);
reset role;
insert into public.push_subscription (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-000000000202', 'https://push.example.com/karl', 'key', 'secret');
insert into public.alert (listing_id, user_id, score)
select id, '00000000-0000-0000-0000-000000000202', 80 from public.listing
	where address = 'Raderagatan 1';

-- Karl deletes his account: he leaves, then the auth user goes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000202"}', false);
set role authenticated;
select test.assert(public.leave_household() = 'left', 'Karl leaves first');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000000202';

select test.assert(
	not exists (select 1 from public.profile where id = '00000000-0000-0000-0000-000000000202'),
	'Karl''s profile is gone'
);
select test.assert(
	not exists (select 1 from public.user_preferences
		where user_id = '00000000-0000-0000-0000-000000000202'),
	'Karl''s personal settings are gone'
);
select test.assert(
	not exists (select 1 from public.push_subscription
		where user_id = '00000000-0000-0000-0000-000000000202'),
	'Karl''s devices are gone'
);
select test.assert(
	not exists (select 1 from public.finance_profile
		where user_id = '00000000-0000-0000-0000-000000000202'),
	'Karl''s finances are gone'
);
select test.assert(
	not exists (select 1 from public.alert where user_id = '00000000-0000-0000-0000-000000000202'),
	'Karl''s alerts are gone'
);
select test.assert(
	(select created_by is null from public.listing where address = 'Raderagatan 1'),
	'the listing Karl added stays, without his name'
);
select test.assert(
	(select author_id is null from public.listing_note where body = 'Fin balkong'),
	'Karl''s note stays for Jana, without his name'
);
select test.assert(
	exists (select 1 from public.listing_status s join public.listing l on l.id = s.listing_id
		where l.address = 'Raderagatan 1' and s.changed_by is null),
	'the status Karl set stays, without his name'
);
select test.assert(
	exists (select 1 from public.profile where id = '00000000-0000-0000-0000-000000000201'
		and household_id is not null),
	'Jana keeps the household'
);

-- Jana, now alone, deletes her account: the household goes with it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000201"}', false);
set role authenticated;
select test.assert_raises(
	'select public.leave_household()', 'last_member', 'the last member must confirm'
);
select test.assert(public.leave_household(true) = 'deleted', 'Jana deletes the household');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000000201';
select test.assert(
	not exists (select 1 from public.household where name = 'Janas hushåll'),
	'the household is gone'
);
select test.assert(
	not exists (select 1 from public.listing where address = 'Raderagatan 1'),
	'its listings are gone'
);
select test.assert(
	not exists (select 1 from public.profile where id = '00000000-0000-0000-0000-000000000201'),
	'Jana''s profile is gone'
);
