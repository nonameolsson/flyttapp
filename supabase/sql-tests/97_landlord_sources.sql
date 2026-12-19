-- Tests for fetched sources that come from the landlord catalog (spec 5,
-- 7.10). Runs after 95_landlords.sql. All addresses here are made up.

\set ON_ERROR_STOP on
\set QUIET on

select household_id as carol_household from public.profile
where id = '00000000-0000-0000-0000-00000000000c' \gset

select test.assert(
	exists (select 1 from public.landlord where id = 'mkb_fastighets_ab'),
	'the catalog has MKB'
);

-- A landlord in the catalog can be ingested without its own migration.
set role service_role;
select test.assert(
	public.ingest_listings('mkb_fastighets_ab', '[
		{"external_id": "100-200-01", "url": "https://example.com/m1", "title": "Lägenhet, 2 rum och kök",
		 "address": "Påhittegatan 5 B", "area": "Malmö", "type": "apartment", "rooms": 2,
		 "size_m2": 55, "rent_sek": 9100, "contract_type": "first_hand"}
	]'::jsonb, :'carol_household') = '{"found": 1, "new": 1}'::jsonb,
	'a catalog landlord is a fetched source'
);
select test.assert_raises(
	$$select public.ingest_listings('made_up_landlord', '[]'::jsonb)$$,
	'unknown_source',
	'a source that is not in the catalog is refused'
);
select test.assert_raises(
	$$select public.ingest_listings('manual', '[]'::jsonb)$$,
	'unknown_source',
	'manual listings are not fetched'
);
reset role;

select test.assert(
	(select count(*) from public.listing_source
		where household_id = :'carol_household' and source = 'mkb_fastighets_ab') = 1,
	'the listing is saved with the landlord as its source'
);
select test.assert_raises(
	$$insert into public.listing_source (listing_id, household_id, source, external_id)
		select listing_id, household_id, 'Not An Id', 'x' from public.listing_source limit 1$$,
	'check constraint',
	'a source name must look like a landlord id'
);
