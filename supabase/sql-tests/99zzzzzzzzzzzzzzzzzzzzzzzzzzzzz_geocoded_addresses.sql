-- Tests for positions looked up from a home's address (issue #260, spec 5,
-- 7.8). Gun and Hugo are in different households. The streets are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000a91', 'gun.geo@example.com'),
	('00000000-0000-0000-0000-000000000a92', 'hugo.geo@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000a901', 'Gunhemmet'),
	('00000000-0000-0000-0000-00000000a902', 'Hugohemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000a901'
	where id = '00000000-0000-0000-0000-000000000a91';
update public.profile set household_id = '00000000-0000-0000-0000-00000000a902'
	where id = '00000000-0000-0000-0000-000000000a92';

-- One fetch of a source's homes for one household.
create function test.geo_fetch(p_source text, p_items jsonb, p_household text default 'a901')
returns void
language sql
as $$
	select public.ingest_listings(p_source, p_items, ('00000000-0000-0000-0000-00000000' || p_household)::uuid);
$$;
create function test.geo_item(p_id text, p_address text, p_more jsonb default '{}')
returns jsonb
language sql
as $$
	select jsonb_build_object(
		'external_id', p_id, 'address', p_address, 'area', 'Linköping',
		'rooms', 2, 'size_m2', 50, 'rent_sek', 7000
	) || p_more;
$$;
-- A home's position in Gun's household: "58.1,15.1,looked" or "none".
create function test.geo_at(p_address text, p_household text default 'a901')
returns text
language sql
as $$
	select coalesce(string_agg(
		coalesce(lat || ',' || lng || case when position_looked_up then ',looked' else '' end, 'none'),
		' ' order by first_seen_at, id), '')
	from public.listing
	where household_id = ('00000000-0000-0000-0000-00000000' || p_household)::uuid and address = p_address;
$$;
-- How many times the made-up addresses are asked for.
create function test.geo_pending(p_key text)
returns bigint
language sql
as $$
	select count(*) from public.pending_geocodes(100) where address_key = p_key;
$$;

-- ---------------------------------------------------------------------------
-- Looking up once for everyone
-- ---------------------------------------------------------------------------

select test.geo_fetch('boio', jsonb_build_array(
	test.geo_item('g1', 'Provgatan 24 A'),
	test.geo_item('g2', 'Flatgatan 1.111'),
	test.geo_item('g3', 'Flatgatan 1.113', '{"rent_sek": 9000}'),
	test.geo_item('g4', 'Utan Nummer')
));
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('g1', 'Provgatan 24 A')), 'a902');

set role service_role;
select test.assert(
	test.geo_pending('provgatan 24a') = 1,
	'a home two households have is asked for once'
);
select test.assert(test.geo_pending('flatgatan 1') = 1, 'two flats in one house are one lookup');
select test.assert(
	(select count(*) = 0 from public.pending_geocodes(100) where address_key = 'utan nummer'),
	'an address without a number is not looked up'
);
select test.assert(
	(select municipality = 'Linköping' and town_lat is not null and town_key = 'linköping'
		from public.pending_geocodes(100) where address_key = 'provgatan 24a'),
	'the lookup gets the town, its municipality and its centre'
);
select test.assert(
	public.save_geocoded_address('provgatan 24a', 'linköping', 58.41, 15.62) = 2,
	'both households get the position'
);
select test.assert(
	public.save_geocoded_address('flatgatan 1', 'linköping', 58.42, 15.63) = 2,
	'both flats get the position'
);
select test.assert(test.geo_pending('provgatan 24a') = 0, 'a found address is not asked for again');
reset role;

select test.assert(test.geo_at('Provgatan 24 A') = '58.41,15.62,looked', 'the position is marked as looked up');
select test.assert(test.geo_at('Provgatan 24 A', 'a902') = '58.41,15.62,looked', 'also in the other household');
select test.assert(
	(select municipality = 'Linköping' from public.listing
		where household_id = '00000000-0000-0000-0000-00000000a901' and address = 'Provgatan 24 A'),
	'the municipality still follows the position'
);

-- The next hourly fetch still states no position. Travel times stay.
insert into public.place (household_id, name, category, lat, lng, is_default)
values ('00000000-0000-0000-0000-00000000a901', 'Jobbet', 'work', 58.4, 15.6, false);
insert into public.commute_time (listing_id, place_id, mode, minutes)
select l.id, p.id, 'cycling', 12
from public.listing l, public.place p
where l.household_id = '00000000-0000-0000-0000-00000000a901' and l.address = 'Provgatan 24 A'
	and p.household_id = l.household_id;
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('g1', 'Provgatan 24 A')));
select test.assert(test.geo_at('Provgatan 24 A') = '58.41,15.62,looked', 'it is still there after the next fetch');
select test.assert(
	(select count(*) = 1 from public.commute_time c join public.listing l on l.id = c.listing_id
		where l.household_id = '00000000-0000-0000-0000-00000000a901'),
	'and its travel times are not thrown away'
);

-- A household that meets the home later gets it at once.
delete from public.listing where household_id = '00000000-0000-0000-0000-00000000a902';
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('g1', 'Provgatan 24 A')), 'a902');
select test.assert(test.geo_at('Provgatan 24 A', 'a902') = '58.41,15.62,looked', 'a new listing gets a saved position');

-- ---------------------------------------------------------------------------
-- A source's own position
-- ---------------------------------------------------------------------------

select test.geo_fetch('boio', jsonb_build_array(
	test.geo_item('g1', 'Provgatan 24 A', '{"lat": 58.5, "lng": 15.5}')));
select test.assert(test.geo_at('Provgatan 24 A') = '58.5,15.5', 'a stated position replaces a looked-up one');
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('g1', 'Provgatan 24 A')));
select test.assert(
	test.geo_at('Provgatan 24 A') = '58.5,15.5',
	'and is not replaced by the looked-up one when the source leaves it out'
);
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('g1', 'Annangatan 2')));
select test.assert(test.geo_at('Annangatan 2') = 'none', 'another address has its own position');

-- A home two sources list: the main one has no position, the other has one.
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('m1', 'Tvågatan 5')));
set role service_role;
select test.assert(public.save_geocoded_address('tvågatan 5', 'linköping', 58.43, 15.64) = 1, 'found');
reset role;
select test.geo_fetch('qasa', jsonb_build_array(
	test.geo_item('q1', 'Tvågatan 5', '{"lat": 58.44, "lng": 15.65}')));
select test.assert(
	test.geo_at('Tvågatan 5') = '58.44,15.65',
	'another source''s position replaces the looked-up one'
);
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('m1', 'Tvågatan 5')));
select test.assert(
	test.geo_at('Tvågatan 5') = '58.44,15.65',
	'and stays when the main source is fetched again'
);

-- ---------------------------------------------------------------------------
-- Not found
-- ---------------------------------------------------------------------------

select test.geo_fetch('boio', jsonb_build_array(test.geo_item('n1', 'Borttappad väg 7')));
set role service_role;
select test.assert(
	public.save_geocoded_address('borttappad väg 7', 'linköping', null, null) = 0,
	'not found gives no home a position'
);
select test.assert(test.geo_pending('borttappad väg 7') = 0, 'and is not asked for again every hour');
reset role;
update public.geocoded_address set looked_up_at = now() - interval '31 days'
	where address_key = 'borttappad väg 7';
set role service_role;
select test.assert(test.geo_pending('borttappad väg 7') = 1, 'but is after 30 days');
reset role;

-- ---------------------------------------------------------------------------
-- What a member entered, and who may read
-- ---------------------------------------------------------------------------

insert into public.listing (household_id, address, area, created_by)
values (
	'00000000-0000-0000-0000-00000000a901', 'Provgatan 24 A', 'Linköping',
	'00000000-0000-0000-0000-000000000a91'
), (
	'00000000-0000-0000-0000-00000000a901', 'Skriven gata 3', 'Linköping',
	'00000000-0000-0000-0000-000000000a91'
);
select test.assert(
	(select lat is null and not position_looked_up from public.listing
		where created_by = '00000000-0000-0000-0000-000000000a91' and address = 'Provgatan 24 A'),
	'a home a member entered gets no looked-up position'
);
set role service_role;
select test.assert(test.geo_pending('skriven gata 3') = 0, 'and its address is not looked up');
reset role;

set role authenticated;
select test.assert_raises(
	'select * from public.geocoded_address',
	'permission denied',
	'members cannot read the addresses'
);
select test.assert_raises(
	'select * from public.pending_geocodes()',
	'permission denied',
	'members cannot ask what is to be looked up'
);
select test.assert_raises(
	$$select public.save_geocoded_address('provgatan 24a', 'linköping', 1, 1)$$,
	'permission denied',
	'members cannot save a position'
);
reset role;
