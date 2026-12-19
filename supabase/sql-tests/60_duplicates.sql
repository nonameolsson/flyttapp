-- Tests for duplicate detection across sources (spec 5) and per-source
-- removal. Runs after 50_search_areas.sql. All addresses here are made up.

\set ON_ERROR_STOP on
\set QUIET on

select household_id as alice_household from public.profile
where id = '00000000-0000-0000-0000-00000000000a' \gset
select household_id as carol_household from public.profile
where id = '00000000-0000-0000-0000-00000000000c' \gset

-- Address normalizing.
select test.assert(private.normalize_address('Dubbelgatan 54 A') = 'dubbelgatan 54a', 'a house letter joins its number');
select test.assert(
	private.normalize_address('  Dubbelgatan  54A, Exempelby ') = 'dubbelgatan 54a',
	'the town and extra spaces are dropped'
);
select test.assert(private.normalize_address('Dubbelgatan 54 A lgh 1102') = 'dubbelgatan 54a', 'apartment numbers are dropped');
select test.assert(private.normalize_address('Dubbelgatan 1 tr') = 'dubbelgatan 1 tr', 'a floor is not a house letter');

-- A landlord's site lists two flats in one building, the same size, different rents.
set role service_role;
select test.assert(
	public.ingest_listings('simrishamns_bostader', '[
		{"external_id": "d1", "url": "https://example.com/d1", "title": "3 rum och kök",
		 "address": "Dubbelgatan 54 A", "area": "Exempelby", "type": "apartment", "rooms": 3,
		 "size_m2": 69, "rent_sek": 8331, "images": ["https://example.com/d1.jpg"]},
		{"external_id": "d2", "url": "https://example.com/d2", "title": "3 rum och kök",
		 "address": "Dubbelgatan 54 A", "area": "Exempelby", "type": "apartment", "rooms": 3,
		 "size_m2": 69, "rent_sek": 8057}
	]'::jsonb, :'alice_household') = '{"found": 2, "new": 2}'::jsonb,
	'two flats from one source are two listings'
);
reset role;

-- Boio lists the same two flats, written differently, plus one other home.
set role service_role;
select test.assert(
	public.ingest_listings('boio', '[
		{"external_id": "b2", "url": "https://example.com/b2", "title": "Boio-rubrik",
		 "address": "Dubbelgatan 54A", "area": "Exempelby", "type": "apartment", "rooms": 3,
		 "size_m2": 69, "rent_sek": 8057, "closes_at": "2026-12-28",
		 "images": ["https://example.com/b2.jpg"]},
		{"external_id": "b1", "url": "https://example.com/b1", "title": "Boio-rubrik",
		 "address": "Dubbelgatan 54 A, Exempelby", "area": "Exempelby", "type": "apartment",
		 "rooms": 3, "size_m2": 69, "rent_sek": 8331},
		{"external_id": "b3", "url": "https://example.com/b3", "address": "Annangatan 2",
		 "area": "Exempelby", "type": "apartment", "rooms": 2, "size_m2": 50, "rent_sek": 6000}
	]'::jsonb, :'alice_household') = '{"found": 3, "new": 1}'::jsonb,
	'listings of homes already known from another source are not new'
);
reset role;

select test.assert(
	(select count(*) from public.listing where household_id = :'alice_household' and address like 'Dubbelgatan%') = 2,
	'the same homes from two sources are one listing each'
);
select test.assert(
	(select bool_and(sd.listing_id = sb.listing_id) from public.listing_source sd
		join public.listing_source sb on (sd.external_id, sb.external_id) in (('d1', 'b1'), ('d2', 'b2'))),
	'each flat is matched to the listing with the same rent'
);
select test.assert(
	(select title = '3 rum och kök' and closes_at = '2026-12-28' from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'b2'),
	'the first source keeps its details and the second fills in what is missing'
);
select test.assert(
	(select array_agg(i.url order by i.url) from public.listing_image i
		join public.listing_source s on s.listing_id = i.listing_id where s.external_id = 'd1')
		= array['https://example.com/d1.jpg']
	and (select array_agg(i.url) from public.listing_image i
		join public.listing_source s on s.listing_id = i.listing_id where s.external_id = 'd2')
		= array['https://example.com/b2.jpg'],
	'images come from the first source, or from the second when the first has none'
);
select test.assert(
	(select count(*) from public.listing_source where external_id in ('d1', 'b1', 'd2', 'b2')
		and household_id = :'carol_household') = 0,
	'merging stays within the household'
);

-- The second source does not overwrite on later runs either.
set role service_role;
select public.ingest_listings('boio', '[
	{"external_id": "b2", "url": "https://example.com/b2", "title": "Ny Boio-rubrik",
	 "address": "Dubbelgatan 54A", "rooms": 3, "size_m2": 69, "rent_sek": 8057},
	{"external_id": "b1", "url": "https://example.com/b1", "title": "Ny Boio-rubrik",
	 "address": "Dubbelgatan 54 A", "rooms": 3, "size_m2": 69, "rent_sek": 8331},
	{"external_id": "b3", "url": "https://example.com/b3", "address": "Annangatan 2",
	 "rooms": 2, "size_m2": 50, "rent_sek": 6000}
]'::jsonb, :'alice_household');
reset role;
select test.assert(
	(select bool_and(title = '3 rum och kök') from public.listing
		where household_id = :'alice_household' and address like 'Dubbelgatan%'),
	'a second source never overwrites the first one''s details'
);

-- The landlord drops d1, which Boio still lists: the listing stays.
set role service_role;
select public.ingest_listings('simrishamns_bostader', '[
	{"external_id": "d2", "url": "https://example.com/d2", "title": "3 rum och kök",
	 "address": "Dubbelgatan 54 A", "type": "apartment", "rooms": 3, "size_m2": 69, "rent_sek": 8057}
]'::jsonb, :'alice_household');
reset role;
select test.assert(
	(select s.removed_at is not null and l.removed_at is null from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'd1'),
	'a listing another source still lists is not removed'
);

-- Boio then drops it too, and the listing is removed; Boio now updates d2 in full.
set role service_role;
select public.ingest_listings('boio', '[
	{"external_id": "b2", "url": "https://example.com/b2", "title": "3 rum och kök",
	 "address": "Dubbelgatan 54A", "rooms": 3, "size_m2": 69, "rent_sek": 8057},
	{"external_id": "b3", "url": "https://example.com/b3", "address": "Annangatan 2",
	 "rooms": 2, "size_m2": 50, "rent_sek": 6000}
]'::jsonb, :'alice_household');
reset role;
select test.assert(
	(select l.removed_at is not null from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'b1'),
	'a listing is removed once no source lists it'
);

-- When the landlord lists it again, it is the same listing again.
set role service_role;
select public.ingest_listings('simrishamns_bostader', '[
	{"external_id": "d1", "url": "https://example.com/d1", "title": "3 rum och kök",
	 "address": "Dubbelgatan 54 A", "rooms": 3, "size_m2": 69, "rent_sek": 8331},
	{"external_id": "d2", "url": "https://example.com/d2", "title": "3 rum och kök",
	 "address": "Dubbelgatan 54 A", "rooms": 3, "size_m2": 69, "rent_sek": 8057}
]'::jsonb, :'alice_household');
reset role;
select test.assert(
	(select l.removed_at is null and s.removed_at is null from public.listing l
		join public.listing_source s on s.listing_id = l.id where s.external_id = 'd1'),
	'a listing back at its source is no longer removed'
);

-- No match without a house number, or with a clearly different home.
set role service_role;
select test.assert(
	public.ingest_listings('qasa', '[
		{"external_id": "qd1", "url": "https://example.com/qd1", "address": "Dubbelgatan",
		 "rooms": 3, "size_m2": 69, "rent_sek": 8331},
		{"external_id": "qd2", "url": "https://example.com/qd2", "address": "Dubbelgatan 54 A",
		 "rooms": 3, "size_m2": 69, "rent_sek": 9500},
		{"external_id": "qd3", "url": "https://example.com/qd3", "address": "Dubbelgatan 54 A",
		 "rooms": 2, "size_m2": 69, "rent_sek": 8331},
		{"external_id": "qd4", "url": "https://example.com/qd4", "address": "Dubbelgatan 54 A",
		 "rooms": 3}
	]'::jsonb, :'alice_household') = '{"found": 4, "new": 4}'::jsonb,
	'a street without a number, another rent, other rooms or too little data is not a match'
);
-- Qasa's fee makes its rent a little higher than the landlord's.
select test.assert(
	public.ingest_listings('qasa', '[
		{"external_id": "qd5", "url": "https://example.com/qd5", "address": "Annangatan 2",
		 "rooms": 2, "size_m2": 51, "rent_sek": 6200}
	]'::jsonb, :'alice_household') ->> 'new' = '0',
	'a rent within 5% and a size within 2 m² is a match'
);
reset role;

-- A fetched listing joins a home a member entered by hand, without overwriting it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.listing (address, area, type, rooms, size_m2, rent_sek, created_by)
values ('Handgatan 7', 'Exempelby', 'apartment', 2, 60, 7000, auth.uid());
insert into public.listing_source (listing_id, source, url)
select id, 'facebook', 'https://www.facebook.com/groups/example/posts/2'
from public.listing where address = 'Handgatan 7';
reset role;
set role service_role;
select test.assert(
	public.ingest_listings('qasa', '[
		{"external_id": "qh", "url": "https://example.com/qh", "address": "Handgatan 7",
		 "title": "Från Qasa", "rooms": 2, "size_m2": 60, "rent_sek": 7100}
	]'::jsonb, :'alice_household') ->> 'new' = '0',
	'a fetched listing of a home entered by hand is not new'
);
select public.ingest_listings('qasa', '[]'::jsonb, :'alice_household');
reset role;
select test.assert(
	(select rent_sek = 7000 and title = 'Från Qasa' and created_by is not null and removed_at is null
		from public.listing where address = 'Handgatan 7'),
	'the hand-entered details stay, gaps are filled, and it is never removed'
);

-- Merging two saved listings moves statuses, notes, hidden and alerts.
insert into public.listing (household_id, address, rooms, rent_sek)
values (:'alice_household', 'Sammangatan 1', 2, 7000), (:'alice_household', 'Sammangatan 1', null, 7000);
select id as keep_id from public.listing where address = 'Sammangatan 1' and rooms is not null \gset
select id as drop_id from public.listing where address = 'Sammangatan 1' and rooms is null \gset
insert into public.listing_source (listing_id, household_id, source, external_id)
values (:'keep_id', :'alice_household', 'qasa', 'm1'), (:'drop_id', :'alice_household', 'boio', 'm2');
insert into public.listing_status (listing_id, household_id, status, changed_by)
values (:'drop_id', :'alice_household', 'saved', '00000000-0000-0000-0000-00000000000a');
insert into public.listing_note (listing_id, household_id, author_id, body)
values (:'drop_id', :'alice_household', '00000000-0000-0000-0000-00000000000a', 'Ring hyresvärden');
insert into public.listing_hidden (listing_id, household_id) values (:'drop_id', :'alice_household');
insert into public.alert (listing_id, user_id, score)
values (:'keep_id', '00000000-0000-0000-0000-00000000000a', 80),
	(:'drop_id', '00000000-0000-0000-0000-00000000000a', 80),
	(:'drop_id', '00000000-0000-0000-0000-00000000000b', 75);
select test.assert(
	private.find_duplicate(:'alice_household', array['boio'], 'Sammangatan 1', null, null, 7000, :'drop_id') = :'keep_id',
	'find_duplicate finds the other listing of the same home'
);
select private.merge_listings(:'keep_id', :'drop_id');
select test.assert(
	not exists (select 1 from public.listing where id = :'drop_id')
		and (select count(*) from public.listing_source where listing_id = :'keep_id') = 2
		and exists (select 1 from public.listing_status where listing_id = :'keep_id' and status = 'saved')
		and exists (select 1 from public.listing_note where listing_id = :'keep_id')
		and exists (select 1 from public.listing_hidden where listing_id = :'keep_id')
		and (select count(*) from public.alert where listing_id = :'keep_id') = 2,
	'merging moves sources, status, notes, hidden and alerts, one alert per member'
);

-- The one-off merge of listings saved before duplicate detection: two homes
-- from one source stay apart even when a third listing matches both.
insert into public.listing (household_id, address, rooms, size_m2, rent_sek, first_seen_at)
values
	(:'carol_household', 'Gamlagatan 3', 3, 70, 8000, now() - interval '3 days'),
	(:'carol_household', 'Gamlagatan 3', 3, 70, 8100, now() - interval '2 days'),
	(:'carol_household', 'Gamlagatan 3', 3, 70, 8000, now() - interval '1 day');
insert into public.listing_source (listing_id, household_id, source, external_id)
select id, household_id,
	case when first_seen_at < now() - interval '36 hours' then 'simrishamns_bostader' else 'qasa' end,
	'old-' || rent_sek || '-' || extract(day from first_seen_at)
from public.listing where address = 'Gamlagatan 3';
select test.assert(private.merge_all_duplicates() = 1, 'the one-off merge merges the duplicate once');
select test.assert(
	(select count(*) from public.listing where address = 'Gamlagatan 3') = 2
		and (select count(*) from public.listing_source s join public.listing l on l.id = s.listing_id
			where l.address = 'Gamlagatan 3' and l.rent_sek = 8000) = 2,
	'the Qasa listing joins the landlord listing with the same rent, and the other flat stays apart'
);
