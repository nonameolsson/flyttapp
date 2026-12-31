-- Positions for fetched homes whose source gives none, looked up from their
-- street address with OpenRouteService's geocoder (issue #260, spec 5, 7.8).
--
-- The hourly run asks for the addresses still unknown (pending_geocodes()) and
-- saves each answer, also "not found" (save_geocoded_address()). The answers
-- are kept by address and town and shared by every household. A trigger on
-- listing puts a looked-up position back whenever a fetch writes none, and
-- keeps a position a source once stated.
--
-- Safe to apply while the current app runs: a new table, one new column with a
-- default, new functions and triggers, and ingest_listings() replaced with the
-- same arguments and answer. Until the new app is live nothing is looked up.

-- ---------------------------------------------------------------------------
-- What has been looked up
-- ---------------------------------------------------------------------------

create table public.geocoded_address (
	-- private.geocode_key() of the address and private.geocode_town() of the area.
	address_key text not null,
	town_key text not null,
	-- Null when the address was not found.
	lat double precision check (lat between -90 and 90),
	lng double precision check (lng between -180 and 180),
	looked_up_at timestamptz not null default now(),
	primary key (address_key, town_key),
	check ((lat is null) = (lng is null))
);

comment on table public.geocoded_address is
	'Positions of street addresses, from OpenRouteService (spec 5). Addresses only, never a household; members cannot read it.';

alter table public.geocoded_address enable row level security;
revoke all on public.geocoded_address from anon, authenticated;
-- Written only by save_geocoded_address().
grant select on public.geocoded_address to service_role;

alter table public.listing
	add column position_looked_up boolean not null default false;

comment on column public.listing.position_looked_up is
	'The position is looked up from the address, not stated by a source (spec 7.8). Set by a trigger.';

-- One home, one lookup: private.normalize_address(), and a flat's number after
-- the house number dropped ("Ryds Allé 1.111" is house 1).
create function private.geocode_key(p_address text)
returns text
language sql
immutable
set search_path = ''
as $$
	select regexp_replace(private.normalize_address(p_address), '(\d[a-zåäö]?)\.\d+', '\1');
$$;

-- "Simrishamn, Skåne" is simrishamn.
create function private.geocode_town(p_area text)
returns text
language sql
immutable
set search_path = ''
as $$
	select lower(btrim(split_part(coalesce(p_area, ''), ',', 1)));
$$;

revoke all on function private.geocode_key(text) from public;
revoke all on function private.geocode_town(text) from public;

-- ---------------------------------------------------------------------------
-- A listing's position
-- ---------------------------------------------------------------------------

-- Only fetched homes: what a member entered is theirs.
create function private.fill_listing_position()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_found public.geocoded_address;
begin
	if new.created_by is not null then
		new.position_looked_up := false;
		return new;
	end if;

	select * into v_found
	from public.geocoded_address g
	where g.address_key = private.geocode_key(new.address)
		and g.town_key = private.geocode_town(new.area)
		and g.lat is not null;

	if new.lat is null or new.lng is null then
		-- A position a source stated stays while the address does: the main
		-- source writes none every hour, also when another source gave one.
		if tg_op = 'UPDATE' and old.lat is not null and not old.position_looked_up
			and old.address is not distinct from new.address
			and old.area is not distinct from new.area
		then
			new.lat := old.lat;
			new.lng := old.lng;
		else
			new.lat := v_found.lat;
			new.lng := v_found.lng;
		end if;
	end if;

	new.position_looked_up := v_found.lat is not null
		and new.lat is not distinct from v_found.lat
		and new.lng is not distinct from v_found.lng;
	return new;
end;
$$;

revoke all on function private.fill_listing_position() from public;

-- The names sort before listing_set_municipality_*, which works from the
-- position these leave.
create trigger listing_fill_position_new
	before insert on public.listing
	for each row execute function private.fill_listing_position();

create trigger listing_fill_position_moved
	before update of lat, lng, address, area on public.listing
	for each row execute function private.fill_listing_position();

-- ---------------------------------------------------------------------------
-- What to look up
-- ---------------------------------------------------------------------------

-- The addresses of fetched, live homes without a position that have a number
-- and are not looked up yet, the newest homes first. "Not found" is asked
-- again after 30 days. With each, the town's municipality and centre, to judge
-- and steer the answer.
create function public.pending_geocodes(p_limit integer default 20)
returns table (
	address_key text,
	town_key text,
	address text,
	area text,
	municipality text,
	town_lat double precision,
	town_lng double precision
)
language sql
stable
security definer
set search_path = ''
as $$
	select h.address_key, h.town_key, h.address, h.area, h.municipality, t.lat, t.lng
	from (
		select distinct on (k.address_key, k.town_key)
			k.address_key, k.town_key, l.address, l.area, l.municipality, l.first_seen_at
		from public.listing l
		cross join lateral (
			select private.geocode_key(l.address) as address_key,
				private.geocode_town(l.area) as town_key
		) k
		where l.created_by is null
			and l.removed_at is null
			and (l.lat is null or l.lng is null)
			and k.address_key ~ '\d'
			and not exists (
				select 1 from public.geocoded_address g
				where g.address_key = k.address_key and g.town_key = k.town_key
					and (g.lat is not null or g.looked_up_at > now() - interval '30 days')
			)
		order by k.address_key, k.town_key, l.first_seen_at desc
	) h
	left join lateral (
		select town.lat, town.lng
		from public.town
		where private.fold_town_name(town.name) = private.fold_town_name(h.town_key)
		order by town.population desc, town.id
		limit 1
	) t on true
	order by h.first_seen_at desc, h.address_key
	limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

revoke all on function public.pending_geocodes(integer) from public, anon, authenticated;
grant execute on function public.pending_geocodes(integer) to service_role;

-- Saves an answer (both null: not found) and gives the position to every
-- household's fetched homes at the address. Returns how many got it.
create function public.save_geocoded_address(
	p_address_key text,
	p_town_key text,
	p_lat double precision,
	p_lng double precision
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count integer := 0;
begin
	insert into public.geocoded_address (address_key, town_key, lat, lng)
	values (p_address_key, p_town_key, p_lat, p_lng)
	on conflict (address_key, town_key) do update
		set lat = excluded.lat, lng = excluded.lng, looked_up_at = now();

	if p_lat is not null then
		update public.listing l set lat = p_lat, lng = p_lng
		where l.created_by is null
			and (l.lat is null or l.lng is null)
			and private.geocode_key(l.address) = p_address_key
			and private.geocode_town(l.area) = p_town_key;
		get diagnostics v_count = row_count;
	end if;
	return v_count;
end;
$$;

revoke all on function public.save_geocoded_address(text, text, double precision, double precision)
	from public, anon, authenticated;
grant execute on function public.save_geocoded_address(text, text, double precision, double precision)
	to service_role;

-- ---------------------------------------------------------------------------
-- The fetch
-- ---------------------------------------------------------------------------

-- As in 20261222121750_listing_changes.sql, except that a source other than
-- the main one replaces a looked-up position with its own.
create or replace function public.ingest_listings(p_source text, p_listings jsonb, p_household uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_now timestamptz := now();
	v_household uuid;
	v_item jsonb;
	v_listing_id uuid;
	v_main boolean;
	v_source public.listing_source;
	v_before public.listing;
	v_new integer := 0;
	v_new_here integer;
	v_found integer := coalesce(jsonb_array_length(p_listings), 0);
begin
	if p_source not in ('qasa', 'boio')
		and not exists (select 1 from public.landlord where id = p_source)
	then
		raise exception 'unknown_source' using errcode = '22023';
	end if;
	if jsonb_typeof(p_listings) is distinct from 'array' then
		raise exception 'invalid_listings' using errcode = '22023';
	end if;

	for v_household in
		select id from public.household where p_household is null or id = p_household
	loop
		v_new_here := 0;

		for v_item in select value from jsonb_array_elements(p_listings) loop
			-- The source's row as the last fetch left it; null when the source
			-- lists the home for the first time.
			select * into v_source
			from public.listing_source
			where household_id = v_household
				and source = p_source
				and external_id = v_item ->> 'external_id';
			v_listing_id := v_source.listing_id;

			if v_listing_id is null then
				v_listing_id := private.find_duplicate(
					v_household,
					array[p_source],
					v_item ->> 'address',
					(v_item ->> 'rooms')::numeric,
					(v_item ->> 'size_m2')::numeric,
					(v_item ->> 'rent_sek')::integer
				);

				if v_listing_id is null then
					insert into public.listing (
						household_id, title, description, address, area, lat, lng, type, rooms,
						size_m2, rent_sek, utilities_sek, balcony, garden, build_year,
						renovation_year, available_from, available_to, closes_at, contract_type,
						furnished, first_seen_at, last_seen_at
					)
					values (
						v_household,
						v_item ->> 'title',
						v_item ->> 'description',
						v_item ->> 'address',
						v_item ->> 'area',
						(v_item ->> 'lat')::double precision,
						(v_item ->> 'lng')::double precision,
						coalesce(v_item ->> 'type', 'other'),
						(v_item ->> 'rooms')::numeric,
						(v_item ->> 'size_m2')::numeric,
						(v_item ->> 'rent_sek')::integer,
						(v_item ->> 'utilities_sek')::integer,
						(v_item ->> 'balcony')::boolean,
						(v_item ->> 'garden')::boolean,
						(v_item ->> 'build_year')::smallint,
						(v_item ->> 'renovation_year')::smallint,
						(v_item ->> 'available_from')::date,
						(v_item ->> 'available_to')::date,
						(v_item ->> 'closes_at')::date,
						coalesce(v_item ->> 'contract_type', 'unknown'),
						(v_item ->> 'furnished')::boolean,
						v_now,
						v_now
					)
					returning id into v_listing_id;

					v_new_here := v_new_here + 1;
				end if;

				insert into public.listing_source (
					listing_id, household_id, source, external_id, url, posted_at, raw_payload,
					last_seen_at, stated_rent_sek, stated_available_from,
					stated_closes_at
				)
				values (
					v_listing_id,
					v_household,
					p_source,
					v_item ->> 'external_id',
					v_item ->> 'url',
					(v_item ->> 'posted_at')::timestamptz,
					v_item -> 'raw',
					v_now,
					(v_item ->> 'rent_sek')::integer,
					(v_item ->> 'available_from')::date,
					(v_item ->> 'closes_at')::date
				);
			else
				update public.listing_source set
					url = v_item ->> 'url',
					posted_at = (v_item ->> 'posted_at')::timestamptz,
					raw_payload = v_item -> 'raw',
					last_seen_at = v_now,
					removed_at = null,
					-- What it last stated: a value it leaves out for a while is kept.
					stated_rent_sek = coalesce((v_item ->> 'rent_sek')::integer, stated_rent_sek),
					stated_available_from = coalesce((v_item ->> 'available_from')::date, stated_available_from),
					stated_closes_at = coalesce((v_item ->> 'closes_at')::date, stated_closes_at)
				where household_id = v_household
					and source = p_source
					and external_id = v_item ->> 'external_id';
			end if;

			select * into v_before from public.listing where id = v_listing_id;

			-- The main source keeps the listing up to date; others fill gaps.
			select l.created_by is null and coalesce((
				select s.source = p_source
				from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
					and s.source not in ('manual', 'facebook')
				order by s.created_at, s.id
				limit 1
			), false)
			into v_main
			from public.listing l
			where l.id = v_listing_id;

			if v_main then
				update public.listing set
					title = v_item ->> 'title',
					description = v_item ->> 'description',
					address = v_item ->> 'address',
					area = v_item ->> 'area',
					lat = (v_item ->> 'lat')::double precision,
					lng = (v_item ->> 'lng')::double precision,
					type = coalesce(v_item ->> 'type', 'other'),
					rooms = (v_item ->> 'rooms')::numeric,
					size_m2 = (v_item ->> 'size_m2')::numeric,
					rent_sek = (v_item ->> 'rent_sek')::integer,
					utilities_sek = (v_item ->> 'utilities_sek')::integer,
					balcony = (v_item ->> 'balcony')::boolean,
					garden = (v_item ->> 'garden')::boolean,
					build_year = (v_item ->> 'build_year')::smallint,
					renovation_year = (v_item ->> 'renovation_year')::smallint,
					available_from = (v_item ->> 'available_from')::date,
					available_to = (v_item ->> 'available_to')::date,
					closes_at = (v_item ->> 'closes_at')::date,
					contract_type = coalesce(v_item ->> 'contract_type', 'unknown'),
					furnished = (v_item ->> 'furnished')::boolean,
					last_seen_at = v_now,
					removed_at = null
				where id = v_listing_id;
			else
				update public.listing l set
					title = coalesce(l.title, v_item ->> 'title'),
					description = coalesce(l.description, v_item ->> 'description'),
					address = coalesce(l.address, v_item ->> 'address'),
					area = coalesce(l.area, v_item ->> 'area'),
					-- A position a source states wins over a looked-up one.
					lat = case when l.position_looked_up
						then coalesce((v_item ->> 'lat')::double precision, l.lat)
						else coalesce(l.lat, (v_item ->> 'lat')::double precision) end,
					lng = case when l.position_looked_up
						then coalesce((v_item ->> 'lng')::double precision, l.lng)
						else coalesce(l.lng, (v_item ->> 'lng')::double precision) end,
					type = case when l.type = 'other' then coalesce(v_item ->> 'type', 'other') else l.type end,
					rooms = coalesce(l.rooms, (v_item ->> 'rooms')::numeric),
					size_m2 = coalesce(l.size_m2, (v_item ->> 'size_m2')::numeric),
					rent_sek = coalesce(l.rent_sek, (v_item ->> 'rent_sek')::integer),
					utilities_sek = coalesce(l.utilities_sek, (v_item ->> 'utilities_sek')::integer),
					balcony = coalesce(l.balcony, (v_item ->> 'balcony')::boolean),
					garden = coalesce(l.garden, (v_item ->> 'garden')::boolean),
					build_year = coalesce(l.build_year, (v_item ->> 'build_year')::smallint),
					renovation_year = coalesce(l.renovation_year, (v_item ->> 'renovation_year')::smallint),
					available_from = coalesce(l.available_from, (v_item ->> 'available_from')::date),
					available_to = coalesce(l.available_to, (v_item ->> 'available_to')::date),
					closes_at = coalesce(l.closes_at, (v_item ->> 'closes_at')::date),
					contract_type = case when l.contract_type = 'unknown'
						then coalesce(v_item ->> 'contract_type', 'unknown') else l.contract_type end,
					furnished = coalesce(l.furnished, (v_item ->> 'furnished')::boolean),
					last_seen_at = v_now,
					removed_at = null
				where l.id = v_listing_id;
			end if;

			perform private.record_listing_changes(v_before, v_source, v_item, v_main, v_now);

			-- Images come from the main source, or from any source when there are none.
			if v_main then
				delete from public.listing_image where listing_id = v_listing_id;
			end if;
			if not exists (select 1 from public.listing_image where listing_id = v_listing_id) then
				insert into public.listing_image (listing_id, household_id, url, position)
				select v_listing_id, v_household, image.url, (image.ordinality - 1)::smallint
				from jsonb_array_elements_text(coalesce(v_item -> 'images', '[]'::jsonb))
					with ordinality as image (url, ordinality)
				where image.url ~ '^https://'
				limit 20;
			end if;
		end loop;

		-- This source's listings that the run no longer returned.
		update public.listing_source set removed_at = v_now
		where household_id = v_household
			and source = p_source
			and removed_at is null
			and last_seen_at < v_now;

		-- Listings that no source lists any more.
		update public.listing l set removed_at = v_now
		where l.household_id = v_household
			and l.removed_at is null
			and exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source = p_source
			)
			and not exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			);

		v_new := greatest(v_new, v_new_here);
	end loop;

	return jsonb_build_object('found', v_found, 'new', v_new);
end;
$$;
