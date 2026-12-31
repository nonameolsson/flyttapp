-- Tests for listings, manual entry, ingest and their RLS.
-- Runs after 10_household.sql, which leaves Alice and Bob in one household
-- and Carol in another. All people, addresses and listings here are made up.

\set ON_ERROR_STOP on
\set QUIET on

grant usage on schema test to service_role;
grant execute on all functions in schema test to service_role;

-- Anonymous visitors see nothing.
set role anon;
select test.assert_raises('select * from public.listing', 'permission denied', 'anon cannot read listings');
reset role;

-- Signed-in users cannot run the ingest; only the service role can.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert_raises(
	'select public.ingest_listings(''qasa'', ''[]''::jsonb)',
	'permission denied',
	'users cannot call ingest_listings'
);
select test.assert_raises(
	'insert into public.scrape_run (source) values (''qasa'')',
	'permission denied',
	'users cannot write fetch runs'
);
reset role;

-- The fetch job saves two listings for every household.
set role service_role;
select test.assert_raises(
	'select public.ingest_listings(''hemnet'', ''[]''::jsonb)', 'unknown_source', 'unknown sources are refused'
);
select test.assert(
	public.ingest_listings('qasa', '[
		{"external_id": "q1", "url": "https://example.com/q1", "address": "Testgatan 1",
		 "area": "Simrishamn", "type": "apartment", "rooms": 3, "size_m2": 75, "rent_sek": 9000,
		 "balcony": true, "contract_type": "second_hand", "posted_at": "2026-12-18T10:00:00Z",
		 "images": ["https://example.com/1.jpg", "http://insecure.example.com/2.jpg"]},
		{"external_id": "q2", "url": "https://example.com/q2", "address": "Provvägen 2",
		 "area": "Kivik", "type": "house", "rooms": 4.5, "rent_sek": 12000}
	]'::jsonb) = '{"found": 2, "new": 2}'::jsonb,
	'ingest reports found and new listings'
);
reset role;

select test.assert(
	(select count(*) from public.listing) = 4,
	'each of the two households gets its own copy of each listing'
);
select test.assert(
	(select count(*) from public.listing_image) = 2,
	'only https images are kept'
);

-- Running again with one listing gone updates the other and marks the gone one removed.
set role service_role;
select test.assert(
	public.ingest_listings('qasa', '[
		{"external_id": "q1", "url": "https://example.com/q1", "address": "Testgatan 1",
		 "area": "Simrishamn", "type": "apartment", "rooms": 3, "size_m2": 75, "rent_sek": 8800,
		 "images": ["https://example.com/1.jpg"]}
	]'::jsonb) = '{"found": 1, "new": 0}'::jsonb,
	'a second run finds no new listings'
);
reset role;
select test.assert(
	(select bool_and(rent_sek = 8800 and l.removed_at is null) from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'q1'),
	'a known listing is updated'
);
select test.assert(
	(select bool_and(l.removed_at is not null) from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'q2'),
	'a listing missing from the run is marked removed at source'
);

-- Alice sees only her household's listings.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing) = 2,
	'Alice sees her household''s two listings'
);
select test.assert(
	(select count(*) from public.listing_source) = 2 and (select count(*) from public.listing_image) = 1,
	'Alice sees her household''s sources and images'
);

-- Alice cannot edit or delete a fetched listing.
update public.listing set rent_sek = 1 where address = 'Testgatan 1';
delete from public.listing where address = 'Testgatan 1';
select test.assert(
	(select rent_sek from public.listing where address = 'Testgatan 1') = 8800,
	'fetched listings cannot be edited or deleted by members'
);

-- Alice adds a listing she found on Facebook.
insert into public.listing (address, area, type, rooms, rent_sek, created_by)
values ('Påhittade gatan 3', 'Simrishamn', 'apartment', 2, 8500, auth.uid());
insert into public.listing_source (listing_id, source, url)
select id, 'facebook', 'https://www.facebook.com/groups/example/posts/1'
from public.listing where address = 'Påhittade gatan 3';
select test.assert(
	(select household_id from public.listing where address = 'Påhittade gatan 3')
		= private.current_household_id(),
	'a manual listing belongs to the user''s household'
);
select test.assert_raises(
	$$insert into public.listing (address, created_by) values ('x', '00000000-0000-0000-0000-00000000000b')$$,
	'row-level security',
	'a manual listing must be created by the signed-in user'
);
select test.assert_raises(
	$$insert into public.listing_source (listing_id, source)
		select id, 'qasa' from public.listing where address = 'Påhittade gatan 3'$$,
	'row-level security',
	'members cannot add a fetched source'
);
select test.assert_raises(
	$$insert into public.listing_source (listing_id, source)
		select id, 'manual' from public.listing where address = 'Testgatan 1'$$,
	'row-level security',
	'members cannot add sources to fetched listings'
);
-- The entry form names a source by its one-time token, and a form saved twice
-- cannot add a second source under the same token.
insert into public.listing (address, type, created_by)
values ('Påhittade gatan 5', 'apartment', auth.uid());
insert into public.listing_source (listing_id, source, external_id)
select id, 'manual', 'form:0f8fad5b-d9cb-469f-a165-70867728950e'
from public.listing where address = 'Påhittade gatan 5';
select test.assert(
	(select l.address from public.listing_source s join public.listing l on l.id = s.listing_id
		where s.external_id = 'form:0f8fad5b-d9cb-469f-a165-70867728950e') = 'Påhittade gatan 5',
	'members can name a manual source by the form token'
);
insert into public.listing (address, type, created_by)
values ('Påhittade gatan 5b', 'apartment', auth.uid());
select test.assert_raises(
	$$insert into public.listing_source (listing_id, source, external_id)
		select id, 'manual', 'form:0f8fad5b-d9cb-469f-a165-70867728950e'
		from public.listing where address = 'Påhittade gatan 5b'$$,
	'duplicate key',
	'the same form token cannot add a second source'
);
select test.assert_raises(
	$$insert into public.listing_source (listing_id, source, external_id)
		select id, 'qasa', 'q1' from public.listing where address = 'Påhittade gatan 5b'$$,
	'row-level security',
	'naming the source id does not let members add a fetched source'
);
delete from public.listing where address in ('Påhittade gatan 5', 'Påhittade gatan 5b');

update public.listing set rent_sek = 8400 where address = 'Påhittade gatan 3';
select test.assert(
	(select rent_sek from public.listing where address = 'Påhittade gatan 3') = 8400,
	'members can edit manual listings'
);
reset role;

-- Bob, in the same household, sees Alice's manual listing; Carol does not.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing where address = 'Påhittade gatan 3') = 1,
	'Bob sees the manual listing'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing) = 2,
	'Carol sees only her household''s listings'
);
select test.assert_raises(
	$$insert into public.listing (household_id, address, created_by)
		select id, 'x', auth.uid() from public.household where false
		union all select '00000000-0000-0000-0000-000000000000'::uuid, 'x', auth.uid()$$,
	'permission denied',
	'the household cannot be chosen when adding a listing'
);
delete from public.listing where address = 'Påhittade gatan 3';
reset role;
select test.assert(
	(select count(*) from public.listing where address = 'Påhittade gatan 3') = 1,
	'Carol cannot delete Alice''s listing'
);

-- A later fetch run does not mark a manual listing removed, and members can delete it.
set role service_role;
select public.ingest_listings('qasa', '[]'::jsonb);
reset role;
select test.assert(
	(select removed_at is null from public.listing where address = 'Påhittade gatan 3'),
	'manual listings are never marked removed by a fetch'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
delete from public.listing where address = 'Påhittade gatan 3';
select test.assert(
	(select count(*) from public.listing where address = 'Påhittade gatan 3') = 0,
	'members can delete manual listings'
);
reset role;
select test.assert(
	(select count(*) from public.listing_source where source = 'facebook') = 0,
	'deleting a listing deletes its sources'
);
