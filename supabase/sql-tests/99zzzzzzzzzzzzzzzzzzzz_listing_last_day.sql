-- Tests for the last application day confirmed from a landlord's reply
-- (spec 7.3, 7.7). Tove and Ulf are in different households; all made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000e81', 'tove.lastday@example.com'),
	('00000000-0000-0000-0000-000000000e82', 'ulf.lastday@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e82"}', false);
set role authenticated;
select public.create_household('Ulfs hushåll');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e81"}', false);
set role authenticated;
select public.create_household('Toves hushåll');
reset role;

-- A fetched listing in Tove's household, with the source's own last day.
insert into public.listing (id, household_id, address, closes_at)
select '00000000-0000-0000-0000-0000000e8111', household_id, 'Svarsgatan 1', '2027-01-20'
	from public.profile where id = '00000000-0000-0000-0000-000000000e81';

update public.listing set closes_at = '2027-01-21'
	where id = '00000000-0000-0000-0000-0000000e8111';
select test.assert(
	(select closes_at = '2027-01-21' from public.listing
		where id = '00000000-0000-0000-0000-0000000e8111'),
	'a fetch changes a last day nobody confirmed'
);

set role authenticated;
select public.set_listing_last_day('00000000-0000-0000-0000-0000000e8111', '2027-01-10');
select test.assert(
	(select closes_at = '2027-01-10' and closes_at_confirmed_at is not null from public.listing
		where id = '00000000-0000-0000-0000-0000000e8111'),
	'a member sets the last day of a fetched listing'
);
reset role;

update public.listing set closes_at = '2027-01-22', rent_sek = 7000
	where id = '00000000-0000-0000-0000-0000000e8111';
select test.assert(
	(select closes_at = '2027-01-10' and rent_sek = 7000 from public.listing
		where id = '00000000-0000-0000-0000-0000000e8111'),
	'a fetch keeps the confirmed day and updates the rest'
);

set role authenticated;
select public.set_listing_last_day('00000000-0000-0000-0000-0000000e8111', '2027-01-12');
select test.assert(
	(select closes_at = '2027-01-12' from public.listing
		where id = '00000000-0000-0000-0000-0000000e8111'),
	'a member can change a confirmed day'
);
select test.assert_raises(
	$$select public.set_listing_last_day('00000000-0000-0000-0000-0000000e8111', null)$$,
	'invalid_day',
	'a day is required'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e82"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.set_listing_last_day('00000000-0000-0000-0000-0000000e8111', '2027-02-01')$$,
	'listing_not_found',
	'another household''s listing cannot be changed'
);
reset role;

set role anon;
select test.assert_raises(
	$$select public.set_listing_last_day('00000000-0000-0000-0000-0000000e8111', '2027-02-01')$$,
	'permission denied',
	'signed-out visitors cannot call it'
);
reset role;
