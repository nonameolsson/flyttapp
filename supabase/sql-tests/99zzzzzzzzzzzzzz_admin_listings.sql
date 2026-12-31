-- Tests for the admin listing tools (issue #121): looking a listing up,
-- marking it removed, and splitting a wrongly merged source off. All
-- addresses and links are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000a01', 'ivo@example.com'),
	('00000000-0000-0000-0000-000000000a02', 'jun@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01"}', false);
set role authenticated;
select public.create_household('Ivos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a02"}', false);
select public.create_household('Juns hushåll');
reset role;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000a01');

select household_id as ivo_household from public.profile
where id = '00000000-0000-0000-0000-000000000a01' \gset
select household_id as jun_household from public.profile
where id = '00000000-0000-0000-0000-000000000a02' \gset

-- Both households get the same Qasa home. In Ivo's, Boio's listing of a
-- different flat at the same address is merged into it.
set role service_role;
select public.ingest_listings('qasa', '[
	{"external_id": "adm-q1", "url": "https://example.com/adm/q1", "title": "Tvåa",
	 "address": "Rättgatan 7", "area": "Exempelby", "type": "apartment", "rooms": 2,
	 "size_m2": 55, "rent_sek": 7000, "images": ["https://example.com/adm/q1.jpg"]}
]'::jsonb, :'ivo_household');
select public.ingest_listings('qasa', '[
	{"external_id": "adm-q1", "url": "https://example.com/adm/q1", "title": "Tvåa",
	 "address": "Rättgatan 7", "area": "Exempelby", "type": "apartment", "rooms": 2,
	 "size_m2": 55, "rent_sek": 7000}
]'::jsonb, :'jun_household');
select public.ingest_listings('boio', '[
	{"external_id": "adm-b1", "url": "https://example.com/adm/b1", "title": "Annan tvåa",
	 "address": "Rättgatan 7", "area": "Exempelby", "type": "apartment", "rooms": 2,
	 "size_m2": 56, "rent_sek": 7100}
]'::jsonb, :'ivo_household');
reset role;

select l.id as merged_listing from public.listing l
where l.household_id = :'ivo_household' and l.address = 'Rättgatan 7' \gset
select test.assert(
	(select count(*) from public.listing_source where listing_id = :'merged_listing') = 2,
	'the two homes were merged into one listing'
);

-- Members cannot use the tools.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a02"}', false);
set role authenticated;
select test.assert_raises(
	'select public.admin_find_listings(''https://example.com/adm/q1'')', 'not_admin',
	'members cannot look listings up'
);
select test.assert_raises(
	format('select public.admin_remove_listing(%L)', :'merged_listing'), 'not_admin',
	'members cannot remove listings'
);
select test.assert_raises(
	'select public.admin_split_listing_source(gen_random_uuid())', 'not_admin',
	'members cannot split listings'
);
select test.assert_raises(
	'update public.listing set removed_by_admin_at = null', 'permission denied',
	'members cannot clear an admin removal'
);
reset role;

-- The admin looks the home up.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01"}', false);
set role authenticated;
select test.assert(
	jsonb_array_length(public.admin_find_listings('https://example.com/adm/q1/')) = 2,
	'a source URL finds the listing in every household'
);
select test.assert(
	(select bool_and((x ->> 'households')::int = 2)
		from jsonb_array_elements(public.admin_find_listings('https://example.com/adm/q1')) x),
	'each result counts the households that have the same home'
);
select test.assert(
	(public.admin_find_listings('https://flyttapp.example/listings/' || :'merged_listing') -> 0 ->> 'id')
		= :'merged_listing'
		and jsonb_array_length(public.admin_find_listings(:'merged_listing')) = 1,
	'an id or a link to the listing finds it'
);
select test.assert(
	jsonb_array_length(public.admin_find_listings(:'merged_listing') -> 0 -> 'sources') = 2
		and not (public.admin_find_listings(:'merged_listing') -> 0 ? 'household_id')
		and not (public.admin_find_listings(:'merged_listing') -> 0 ? 'status'),
	'a result lists its sources but not its household or status'
);
-- By address or title, whatever the case; what someone entered themselves is not found that way.
reset role;
insert into public.listing (household_id, created_by, title, address, type)
values (:'jun_household', '00000000-0000-0000-0000-000000000a02', 'Egen trea', 'Handgatan 3', 'apartment')
returning id as own_listing \gset
set role authenticated;
select test.assert(
	jsonb_array_length(public.admin_find_listings('rättgatan 7')) = 2
		and jsonb_array_length(public.admin_find_listings('RÄTTGATAN')) = 2,
	'part of an address finds the listing in every household'
);
select test.assert(
	public.admin_find_listings('Handgatan') = '[]'::jsonb
		and jsonb_array_length(public.admin_find_listings(:'own_listing')) = 1,
	'a home entered by hand is found by id only'
);
select test.assert(
	public.admin_find_listings('ä') = '[]'::jsonb and public.admin_find_listings('%%%') = '[]'::jsonb,
	'too short a text, or a wildcard, finds nothing'
);
select test.assert(
	public.admin_find_listings('https://example.com/nothing') = '[]'::jsonb
		and public.admin_find_listings('  ') = '[]'::jsonb,
	'nothing matches an unknown link or an empty query'
);

-- Marking it removed outlasts the next fetch; restoring brings it back.
select public.admin_remove_listing(:'merged_listing');
reset role;
set role service_role;
select public.ingest_listings('qasa', '[
	{"external_id": "adm-q1", "url": "https://example.com/adm/q1", "title": "Tvåa",
	 "address": "Rättgatan 7", "area": "Exempelby", "type": "apartment", "rooms": 2,
	 "size_m2": 55, "rent_sek": 7000, "images": ["https://example.com/adm/q1.jpg"]}
]'::jsonb, :'ivo_household');
reset role;
select test.assert(
	(select removed_at is not null and removed_by_admin_at is not null
		from public.listing where id = :'merged_listing'),
	'a listing an admin removed stays removed when its source lists it again'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01"}', false);
set role authenticated;
select public.admin_restore_listing(:'merged_listing');
reset role;
select test.assert(
	(select removed_at is null and removed_by_admin_at is null
		from public.listing where id = :'merged_listing'),
	'restoring a listing that a source still lists makes it live'
);

-- Splitting Boio's source off.
select id as boio_source from public.listing_source
where listing_id = :'merged_listing' and source = 'boio' \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01"}', false);
set role authenticated;
select public.admin_split_listing_source(:'boio_source') as split_listing \gset
reset role;

select test.assert(
	(select listing_id from public.listing_source where id = :'boio_source') = :'split_listing'
		and (select count(*) from public.listing_source where listing_id = :'merged_listing') = 1,
	'the source moves to a listing of its own'
);
select test.assert(
	(select household_id = :'ivo_household' and alerts_skipped and created_by is null
			and removed_at is null and address = 'Rättgatan 7'
		from public.listing where id = :'split_listing')
		and (select count(*) from public.listing_image where listing_id = :'split_listing') = 1,
	'the new listing is in the same household, a copy with images, and never alerts'
);

set role service_role;
select public.ingest_listings('boio', '[
	{"external_id": "adm-b1", "url": "https://example.com/adm/b1", "title": "Annan tvåa",
	 "address": "Rättgatan 7", "area": "Exempelby", "type": "apartment", "rooms": 2,
	 "size_m2": 56, "rent_sek": 7100}
]'::jsonb, :'ivo_household');
reset role;
select test.assert(
	(select listing_id from public.listing_source where id = :'boio_source') = :'split_listing'
		and (select title = 'Annan tvåa' and rent_sek = 7100
			from public.listing where id = :'split_listing'),
	'the next fetch keeps the source with its new listing and updates it'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01"}', false);
set role authenticated;
select test.assert_raises(
	format('select public.admin_split_listing_source(%L)', :'boio_source'), 'only_source',
	'a listing''s only source cannot be split off'
);
select test.assert_raises(
	'select public.admin_remove_listing(gen_random_uuid())', 'not_found',
	'removing an unknown listing fails'
);
reset role;
