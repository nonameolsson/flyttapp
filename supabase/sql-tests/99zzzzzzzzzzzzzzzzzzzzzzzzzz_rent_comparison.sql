-- Tests for comparing a home's rent with similar homes (issue #223). Rut has a
-- household, Sam another. All homes are made up, in Kiruna, where no earlier
-- file puts any.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000002301', 'rut23@example.com'),
	('00000000-0000-0000-0000-000000002302', 'sam23@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002301"}', false);
set role authenticated;
select public.create_household('Ruts hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002302"}', false);
select public.create_household('Sams hushåll');
reset role;

create function pg_temp.household(p_user integer)
returns uuid
language sql
as $$
	select household_id from public.profile
	where id = ('00000000-0000-0000-0000-00000000' || (2300 + p_user))::uuid;
$$;

create function pg_temp.id(p_n integer)
returns uuid
language sql
immutable
as $$
	select ('00000000-0000-0000-0000-000000023' || lpad(p_n::text, 3, '0'))::uuid;
$$;

-- A fetched two-room flat of 60 m² with a first-hand contract in Kiruna,
-- at p_per_m2 kronor per m², from Qasa under the given external id.
create function pg_temp.fetched(p_n integer, p_per_m2 integer, p_external text, p_user integer default 1)
returns uuid
language sql
as $$
	insert into public.listing (id, household_id, area, type, rooms, size_m2, rent_sek, contract_type)
	values (pg_temp.id(p_n), pg_temp.household(p_user), 'Kiruna', 'apartment', 2, 60, p_per_m2 * 60,
		'first_hand');
	insert into public.listing_source (listing_id, household_id, source, external_id)
	values (pg_temp.id(p_n), pg_temp.household(p_user), 'qasa', p_external);
	select pg_temp.id(p_n);
$$;

create function pg_temp.compared(p_listing uuid)
returns text
language sql
as $$
	select coalesce(
		(select median_per_m2 || ' of ' || homes from private.comparable_rent(p_listing)), 'none'
	);
$$;

-- The home compared (130 per m²), and seven like it.
select pg_temp.fetched(1, 130, 'mine');
select pg_temp.fetched(10 + n, 100 + 2 * n, 'like-' || n) from generate_series(0, 6) as n;

select test.assert(
	(select municipality from public.listing where id = pg_temp.id(1)) = 'Kiruna',
	'the municipality comes from the area''s name'
);
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = 'none', 'seven homes are too few to compare with'
);

select pg_temp.fetched(17, 114, 'like-7');
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '107 of 8', 'the median of eight, the home itself left out'
);
select test.assert(
	(select low_per_m2 || '-' || high_per_m2 from private.comparable_rent(pg_temp.id(1)))
		= '104-110',
	'the middle half of the eight'
);

-- ---------------------------------------------------------------------------
-- Each home once
-- ---------------------------------------------------------------------------

-- Sam's household has two of the same homes, the compared one too.
select pg_temp.fetched(101, 100, 'like-0', 2);
select pg_temp.fetched(102, 130, 'mine', 2);
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '107 of 8',
	'another household''s copy counts neither as another home nor the home itself'
);

-- Merged from two sources here, seen from only the second one there.
insert into public.listing_source (listing_id, household_id, source, external_id)
values (pg_temp.id(10), pg_temp.household(1), 'boio', 'like-0-boio');
insert into public.listing (id, household_id, area, type, rooms, size_m2, rent_sek, contract_type)
values (pg_temp.id(103), pg_temp.household(2), 'Kiruna', 'apartment', 2, 60, 6000, 'first_hand');
insert into public.listing_source (listing_id, household_id, source, external_id)
values (pg_temp.id(103), pg_temp.household(2), 'boio', 'like-0-boio');
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '107 of 8', 'a merged home counts once'
);

-- ---------------------------------------------------------------------------
-- What is never counted
-- ---------------------------------------------------------------------------

-- Entered and pasted by members, one by an account since deleted.
insert into public.listing
	(id, household_id, area, type, rooms, size_m2, rent_sek, contract_type, created_by)
values
	(pg_temp.id(201), pg_temp.household(1), 'Kiruna', 'apartment', 2, 60, 600, 'first_hand',
		'00000000-0000-0000-0000-000000002301'),
	(pg_temp.id(202), pg_temp.household(2), 'Kiruna', 'apartment', 2, 60, 600, 'first_hand', null),
	-- Entered by hand, then found at a source too.
	(pg_temp.id(203), pg_temp.household(2), 'Kiruna', 'apartment', 2, 60, 600, 'first_hand', null);
insert into public.listing_source (listing_id, household_id, source, external_id) values
	(pg_temp.id(201), pg_temp.household(1), 'manual', 'm-201'),
	(pg_temp.id(202), pg_temp.household(2), 'facebook', 'm-202'),
	(pg_temp.id(203), pg_temp.household(2), 'manual', 'm-203'),
	(pg_temp.id(203), pg_temp.household(2), 'qasa', 'found-203');

-- Fetched, but unlike the home or no longer telling anything.
select pg_temp.fetched(300 + n, 10, 'other-' || n) from generate_series(1, 9) as n;
update public.listing set contract_type = 'second_hand' where id = pg_temp.id(301);
update public.listing set type = 'house' where id = pg_temp.id(302);
update public.listing set rooms = 3 where id = pg_temp.id(303);
update public.listing set size_m2 = 90 where id = pg_temp.id(304);
update public.listing set size_m2 = 40 where id = pg_temp.id(305);
update public.listing set area = 'Gällivare' where id = pg_temp.id(306);
update public.listing set last_seen_at = now() - interval '13 months' where id = pg_temp.id(307);
update public.listing set removed_at = now(), removed_by_admin_at = now() where id = pg_temp.id(308);
-- A summer let.
update public.listing set available_from = '2027-06-01', available_to = '2027-08-31'
where id = pg_temp.id(309);

select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '107 of 8',
	'entered listings, unlike homes, short lets, old ones and broken ones are not counted'
);

-- A home no longer available still counts, and so do one with half a room
-- more and one a fifth smaller.
select pg_temp.fetched(401, 90, 'gone');
update public.listing set removed_at = now(), last_seen_at = now() - interval '11 months'
where id = pg_temp.id(401);
select pg_temp.fetched(402, 90, 'half');
update public.listing set rooms = 2.5 where id = pg_temp.id(402);
select pg_temp.fetched(403, 90, 'small');
update public.listing set size_m2 = 48, rent_sek = 90 * 48 where id = pg_temp.id(403);
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '104 of 11', 'gone, half a room more and a bit smaller count'
);

-- A let of half a year counts.
update public.listing set available_from = '2027-01-01', available_to = '2027-06-30'
where id = pg_temp.id(403);
select test.assert(
	pg_temp.compared(pg_temp.id(1)) = '104 of 11', 'a longer let with an end counts'
);

-- ---------------------------------------------------------------------------
-- Which listings can be compared, and where a home is
-- ---------------------------------------------------------------------------

-- A member's own entry is compared with the fetched homes, and placed by its
-- position: nearest Kiruna town.
insert into public.listing
	(id, household_id, lat, lng, area, type, rooms, size_m2, rent_sek, contract_type, created_by)
values (pg_temp.id(501), pg_temp.household(1), 67.855, 20.225, 'Centrum', 'apartment', 2, 60, 9000,
	'first_hand', '00000000-0000-0000-0000-000000002301');
select test.assert(
	(select municipality from public.listing where id = pg_temp.id(501)) = 'Kiruna',
	'the municipality comes from the position'
);
select test.assert(
	pg_temp.compared(pg_temp.id(501)) = '105 of 12', 'an entered listing is compared too'
);

update public.listing set lat = null, lng = null, area = 'Ingenstans' where id = pg_temp.id(501);
select test.assert(
	(select municipality from public.listing where id = pg_temp.id(501)) is null
		and pg_temp.compared(pg_temp.id(501)) = 'none',
	'an unknown place cannot be compared'
);
update public.listing set area = 'kiruna, Norrbotten' where id = pg_temp.id(501);
select test.assert(
	(select municipality from public.listing where id = pg_temp.id(501)) = 'Kiruna',
	'moving the area places it again'
);
update public.listing set contract_type = 'unknown' where id = pg_temp.id(501);
select test.assert(
	pg_temp.compared(pg_temp.id(501)) = 'none', 'an unknown contract cannot be compared'
);
update public.listing set contract_type = 'first_hand', size_m2 = null where id = pg_temp.id(501);
select test.assert(
	pg_temp.compared(pg_temp.id(501)) = 'none', 'a home without a size cannot be compared'
);

-- Rooms are compared by size alone.
insert into public.listing (id, household_id, area, type, rooms, size_m2, rent_sek, contract_type)
select pg_temp.id(600 + n), pg_temp.household(1), 'Kiruna', 'room', n % 4 + 1, 15, 3000,
	'second_hand'
from generate_series(0, 8) as n;
insert into public.listing_source (listing_id, household_id, source, external_id)
select pg_temp.id(600 + n), pg_temp.household(1), 'qasa', 'room-' || n from generate_series(0, 8) as n;
select test.assert(
	pg_temp.compared(pg_temp.id(600)) = '200 of 8', 'rooms are compared whatever their room count'
);

-- ---------------------------------------------------------------------------
-- Who may ask
-- ---------------------------------------------------------------------------

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002301"}', false);
set role authenticated;
select test.assert(
	(select homes from public.rent_comparison('00000000-0000-0000-0000-000000023001')) = 11,
	'a member gets the comparison for the household''s listing'
);
select test.assert(
	(select count(*) from public.rent_comparison('00000000-0000-0000-0000-000000023102')) = 0,
	'and nothing for another household''s'
);
select test.assert(
	(select count(*) from public.similar_listings('00000000-0000-0000-0000-000000023001')) = 5,
	'a member sees at most five similar homes of the household''s own'
);
select test.assert(
	(select bool_and(removed_at is null and size_m2 = 60)
		from public.similar_listings('00000000-0000-0000-0000-000000023001')),
	'the ones still listed and closest in size come first'
);
select test.assert(
	not exists (
		select 1 from public.similar_listings('00000000-0000-0000-0000-000000023001')
		where id in ('00000000-0000-0000-0000-000000023001', '00000000-0000-0000-0000-000000023101')
	),
	'never the home itself or another household''s'
);
select test.assert(
	(select count(*) from public.similar_listings('00000000-0000-0000-0000-000000023102')) = 0,
	'nothing about another household''s listing'
);
select test.assert_raises(
	$$select * from private.comparable_rent('00000000-0000-0000-0000-000000023001')$$,
	'permission denied',
	'the inner function is not for members'
);
select test.assert_raises(
	$$update public.listing set municipality = 'Malmö'
		where id = '00000000-0000-0000-0000-000000023501'$$,
	'permission denied',
	'members cannot set the municipality'
);
reset role;
set role anon;
select test.assert_raises(
	$$select * from public.rent_comparison('00000000-0000-0000-0000-000000023001')$$,
	'permission denied',
	'anon cannot ask'
);
select test.assert_raises(
	$$select * from public.similar_listings('00000000-0000-0000-0000-000000023001')$$,
	'permission denied',
	'anon cannot list'
);
reset role;
