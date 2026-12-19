-- Tests for search areas (spec 7.10), per-household ingest and the areas in
-- pending_alerts(). Runs after 40_push_alerts.sql: Alice and Bob share a
-- household, Carol has her own. All places and listings here are made up.

\set ON_ERROR_STOP on
\set QUIET on

set role anon;
select test.assert_raises('select * from public.search_area', 'permission denied', 'anon cannot read search areas');
reset role;

-- Alice adds two areas to her household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.search_area (name, center_lat, center_lng, qasa_area, landlords)
values ('Exempelby', 55.5, 14.3, 'se/exempelby', array['simrishamns_bostader']);
insert into public.search_area (name, center_lat, center_lng) values ('Testköping', 55.6, 14.1);
select test.assert(
	(select count(*) from public.search_area where household_id = private.current_household_id()) = 2,
	'areas belong to the member''s household'
);
select test.assert(
	(select qasa_area is null and landlords = '{}' from public.search_area where name = 'Testköping'),
	'an area can skip Qasa and landlords'
);
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng, qasa_area) values ('x', 55, 14, 'https://qasa.com')$$,
	'search_area_qasa_area_check',
	'a Qasa area must look like se/town'
);
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng) values (' ', 55, 14)$$,
	'search_area_name_check',
	'an area needs a name'
);
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng) values ('x', 95, 14)$$,
	'search_area_center_lat_check',
	'the center must be a real coordinate'
);
select test.assert_raises(
	$$insert into public.search_area (household_id, name, center_lat, center_lng)
		values (gen_random_uuid(), 'x', 55, 14)$$,
	'permission denied',
	'members cannot choose the household of an area'
);
update public.search_area set name = 'Exempelby centrum' where name = 'Exempelby';
select test.assert(
	exists (select 1 from public.search_area where name = 'Exempelby centrum'),
	'members can rename an area'
);
reset role;

-- Bob, in the same household, sees them; Carol does not and cannot change them.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert((select count(*) from public.search_area) = 2, 'Bob sees his household''s areas');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert((select count(*) from public.search_area) = 0, 'Carol sees no other household''s areas');
update public.search_area set name = 'hacked';
delete from public.search_area;
reset role;
select test.assert(
	(select count(*) from public.search_area where name <> 'hacked') = 2,
	'Carol cannot edit or remove another household''s areas'
);

-- A household has at most ten areas.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
insert into public.search_area (name, center_lat, center_lng)
select 'Ort ' || n, 56, 13 from generate_series(1, 10) n;
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng) values ('Ort 11', 56, 13)$$,
	'too_many_areas',
	'an eleventh area is refused'
);
delete from public.search_area;
select test.assert((select count(*) from public.search_area) = 0, 'members can remove their areas');
reset role;

-- The fetch job saves a run for one household only.
select household_id as alice_household from public.profile
where id = '00000000-0000-0000-0000-00000000000a' \gset
set role service_role;
select public.ingest_listings(
	'qasa',
	'[{"external_id": "area-1", "url": "https://example.com/area-1", "area": "Exempelby",
	   "type": "apartment", "rooms": 3, "rent_sek": 9000}]'::jsonb,
	:'alice_household'
);
reset role;
select test.assert(
	(select count(*) from public.listing_source where external_id = 'area-1') = 1
		and (select l.household_id from public.listing l join public.listing_source s on s.listing_id = l.id
			where s.external_id = 'area-1')
			= :'alice_household',
	'a run for one household reaches only that household'
);

-- Alerts get the household's areas for scoring.
set role service_role;
select test.assert(
	(select r -> 'areas' from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a')
		@> '[{"name": "Exempelby centrum", "center_lat": 55.5, "center_lng": 14.3}]'::jsonb,
	'pending alerts include the member''s household areas'
);
reset role;
