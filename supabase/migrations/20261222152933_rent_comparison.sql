-- How a home's rent compares with similar homes (issue #223, spec 7.2). The
-- low-rent warning of spec 7.9 (issue #21) is to use the same number:
-- private.comparable_rent().
--
-- Safe to apply while the current app runs: a new nullable column that only
-- triggers fill, two indexes and new functions.

-- ---------------------------------------------------------------------------
-- The municipality of each listing
-- ---------------------------------------------------------------------------

alter table public.listing add column municipality text;

comment on column public.listing.municipality is
	'The municipality (kommun) the home is in, from its position, else from its area''s name. Set by a trigger; null when neither tells.';

create index town_lat_idx on public.town (lat);

-- The municipality of the town nearest the position, or of the largest town
-- with the area's name ("Simrishamn, Skåne" is Simrishamn).
create function private.town_municipality(
	p_lat double precision,
	p_lng double precision,
	p_area text
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(
		(
			select t.municipality
			from public.town t
			where t.lat between p_lat - 0.25 and p_lat + 0.25
				and t.lng between p_lng - 0.5 and p_lng + 0.5
			order by (t.lat - p_lat) ^ 2 + ((t.lng - p_lng) * cos(radians(p_lat))) ^ 2, t.population desc
			limit 1
		),
		(
			select t.municipality
			from public.town t
			where private.fold_town_name(t.name)
				= private.fold_town_name(btrim(split_part(p_area, ',', 1)))
			order by t.population desc, t.id
			limit 1
		)
	);
$$;

revoke all on function private.town_municipality(double precision, double precision, text) from public;

create function private.set_listing_municipality()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	new.municipality := private.town_municipality(new.lat, new.lng, new.area);
	return new;
end;
$$;

revoke all on function private.set_listing_municipality() from public;

create trigger listing_set_municipality_new
	before insert on public.listing
	for each row execute function private.set_listing_municipality();

-- Only when what it is worked out from changes: every fetch writes these
-- columns again.
create trigger listing_set_municipality_moved
	before update of lat, lng, area on public.listing
	for each row
	when (
		old.lat is distinct from new.lat
		or old.lng is distinct from new.lng
		or old.area is distinct from new.area
	)
	execute function private.set_listing_municipality();

-- The homes already saved. Filling it in is not a change to them.
alter table public.listing disable trigger listing_set_updated_at;
update public.listing set municipality = private.town_municipality(lat, lng, area);
alter table public.listing enable trigger listing_set_updated_at;

create index listing_comparable_idx on public.listing (municipality, contract_type, type)
	where created_by is null;

-- ---------------------------------------------------------------------------
-- The comparison
-- ---------------------------------------------------------------------------

-- The median rent per m² of the homes like p_listing, the two figures the
-- middle half of them lies between, and how many there are. No row when there are fewer than 8, or when the listing lacks what it takes
-- to compare (municipality, first- or second-hand, type, rent and size).
--
-- Like it: same municipality, contract type and type (a room, a flat or a
-- house), a size from 80 % to 125 % of its own, and for a flat or a house the
-- same number of rooms, give or take half a room; seen in the last 12 months,
-- also when no longer available. A let that ends within four months is priced
-- as a short one and is not counted.
--
-- It counts fetched homes of every household, each home once, and never
-- p_listing itself. A listing a member entered or pasted is private to the
-- household and is never counted.
create function private.comparable_rent(p_listing uuid)
returns table (median_per_m2 integer, low_per_m2 integer, high_per_m2 integer, homes integer)
language sql
stable
security definer
set search_path = ''
as $$
	with target as (
		select l.id, l.municipality, l.contract_type, l.type, l.rooms, l.size_m2
		from public.listing l
		where l.id = p_listing
			and l.municipality is not null
			and l.contract_type in ('first_hand', 'second_hand')
			and l.type in ('apartment', 'house', 'room')
			and l.rent_sek > 0
			and l.size_m2 > 0
	),
	candidates as (
		select l.id, l.rent_sek / l.size_m2 as per_m2, l.last_seen_at
		from target t
		join public.listing l
			on l.municipality = t.municipality
			and l.contract_type = t.contract_type
			and l.type = t.type
		where l.created_by is null
			-- Marked broken by an admin.
			and l.removed_by_admin_at is null
			and l.last_seen_at > now() - interval '12 months'
			and l.rent_sek > 0
			and l.size_m2 between t.size_m2 * 0.8 and t.size_m2 * 1.25
			and (
				t.type = 'room' or t.rooms is null
				or l.rooms between t.rooms - 0.5 and t.rooms + 0.5
			)
			and (
				l.available_to is null
				or l.available_to - coalesce(l.available_from, l.first_seen_at::date) >= 120
			)
	),
	-- The sources' own ids tell that two households' listings are one home.
	refs as (
		select s.listing_id, s.source, s.source || ':' || s.external_id as ref
		from public.listing_source s
		where s.listing_id in (select id from candidates union all select id from target)
	),
	-- A home merged from two sources in one household may have only one of
	-- them in another: each id stands for the first of those it is seen with.
	alias as (
		select a.ref, min(b.ref) as home
		from refs a
		join refs b on b.listing_id = a.listing_id
		group by a.ref
	),
	listings as (
		select r.listing_id, min(a.home) as home,
			bool_or(r.source in ('manual', 'facebook')) as entered
		from refs r
		join alias a on a.ref = r.ref
		group by r.listing_id
	),
	others as (
		select distinct on (x.home) c.per_m2
		from candidates c
		join listings x on x.listing_id = c.id
		where not x.entered
			and x.home is distinct from (
				select x2.home from listings x2 where x2.listing_id = p_listing
			)
			and c.id <> p_listing
		order by x.home, c.last_seen_at desc, c.id
	)
	select
		round(percentile_cont(0.5) within group (order by o.per_m2))::integer,
		round(percentile_cont(0.25) within group (order by o.per_m2))::integer,
		round(percentile_cont(0.75) within group (order by o.per_m2))::integer,
		count(*)::integer
	from others o
	having count(*) >= 8;
$$;

revoke all on function private.comparable_rent(uuid) from public;

-- For a member, about one of the household's own listings. Only these figures
-- and the count leave the database.
create function public.rent_comparison(p_listing uuid)
returns table (median_per_m2 integer, low_per_m2 integer, high_per_m2 integer, homes integer)
language sql
stable
security definer
set search_path = ''
as $$
	select c.median_per_m2, c.low_per_m2, c.high_per_m2, c.homes
	from private.comparable_rent(p_listing) c
	where exists (
		select 1 from public.listing l
		where l.id = p_listing and l.household_id = private.current_household_id()
	);
$$;

revoke all on function public.rent_comparison(uuid) from public, anon;
grant execute on function public.rent_comparison(uuid) to authenticated;

-- The household's own fetched homes that the rule above calls like p_listing,
-- to look at: the ones still listed and closest in size first. Security
-- invoker, so row-level security keeps it to the household's listings.
create function public.similar_listings(p_listing uuid)
returns table (
	id uuid,
	title text,
	address text,
	rooms numeric,
	size_m2 numeric,
	rent_sek integer,
	removed_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
	with target as (
		select l.id, l.household_id, l.municipality, l.contract_type, l.type, l.rooms, l.size_m2
		from public.listing l
		where l.id = p_listing
			and l.municipality is not null
			and l.contract_type in ('first_hand', 'second_hand')
			and l.type in ('apartment', 'house', 'room')
			and l.rent_sek > 0
			and l.size_m2 > 0
	)
	select l.id, l.title, l.address, l.rooms, l.size_m2, l.rent_sek, l.removed_at
	from target t
	join public.listing l
		on l.household_id = t.household_id
		and l.municipality = t.municipality
		and l.contract_type = t.contract_type
		and l.type = t.type
	where l.id <> t.id
		and l.created_by is null
		and l.removed_by_admin_at is null
		and l.last_seen_at > now() - interval '12 months'
		and l.rent_sek > 0
		and l.size_m2 between t.size_m2 * 0.8 and t.size_m2 * 1.25
		and (
			t.type = 'room' or t.rooms is null
			or l.rooms between t.rooms - 0.5 and t.rooms + 0.5
		)
		and (
			l.available_to is null
			or l.available_to - coalesce(l.available_from, l.first_seen_at::date) >= 120
		)
	order by l.removed_at is not null, abs(l.size_m2 - t.size_m2), l.last_seen_at desc, l.id
	limit 5;
$$;

revoke all on function public.similar_listings(uuid) from public, anon;
grant execute on function public.similar_listings(uuid) to authenticated;
