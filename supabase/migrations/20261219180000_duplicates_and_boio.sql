-- Duplicate detection across sources (spec 5) and the Boio source.
--
-- The same home is often listed on more than one site (for example on a
-- landlord's own site and on Boio). The fetch now merges such listings into
-- one listing with several sources: when a source brings a listing it has not
-- seen before, the household's listings are searched for the same home (same
-- street address, rent and size) that does not already come from that source.
--
-- Each source of a listing now keeps its own "last seen" and "removed" dates,
-- so a merged listing is marked removed only when every source has dropped it.
-- Listings already in the database are merged once by this migration.

-- ---------------------------------------------------------------------------
-- Sources
-- ---------------------------------------------------------------------------

alter table public.listing_source drop constraint listing_source_source_check;
alter table public.listing_source add constraint listing_source_source_check
	check (source in ('manual', 'facebook', 'qasa', 'simrishamns_bostader', 'boio'));

-- When this source last returned the listing, and when it stopped. Always null
-- for manual and Facebook sources, which never disappear.
alter table public.listing_source
	add column last_seen_at timestamptz,
	add column removed_at timestamptz;

update public.listing_source s set
	last_seen_at = l.last_seen_at,
	removed_at = l.removed_at
from public.listing l
where l.id = s.listing_id and s.source not in ('manual', 'facebook');

comment on column public.listing_source.removed_at is
	'When this source stopped listing the home; the listing is removed when all its sources are.';

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------

-- A street address in a form two sites agree on: the part before the first
-- comma, lower case, single spaces, an apartment number ("lgh 1102") dropped
-- and a house letter joined to its number ("54 A" becomes "54a").
create function private.normalize_address(p_address text)
returns text
language sql
immutable
set search_path = ''
as $$
	select nullif(btrim(regexp_replace(
		regexp_replace(
			regexp_replace(lower(split_part(coalesce(p_address, ''), ',', 1)), '\m(lgh|lägenhet)\.?\s*\d+', '', 'g'),
			'(\d)\s*([a-zåäö])(\s|$)', '\1\2\3', 'g'
		),
		'\s+', ' ', 'g'
	)), '');
$$;

-- The household's listing that is the same home as the given details, or
-- null. Same home means the same street address with a house number, rooms
-- that agree when both are known, size within 2 m² and rent within 5% when
-- known (sites add fees differently), and at least one of size and rent known
-- on both sides. A listing that already has one of p_sources is never a match
-- (two listings from one source are two homes), nor is one removed more than
-- 30 days ago. When several match, the closest rent wins.
create function private.find_duplicate(
	p_household uuid,
	p_sources text[],
	p_address text,
	p_rooms numeric,
	p_size numeric,
	p_rent integer,
	p_except uuid default null
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
	select l.id
	from public.listing l
	where l.household_id = p_household
		and (p_except is null or l.id <> p_except)
		and private.normalize_address(p_address) ~ '\d'
		and private.normalize_address(l.address) = private.normalize_address(p_address)
		and (l.removed_at is null or l.removed_at > now() - interval '30 days')
		and (l.rooms is null or p_rooms is null or l.rooms = p_rooms)
		and (l.size_m2 is null or p_size is null or abs(l.size_m2 - p_size) <= 2)
		and (
			l.rent_sek is null or p_rent is null
			or abs(l.rent_sek - p_rent) <= 0.05 * greatest(l.rent_sek, p_rent)
		)
		and ((l.size_m2 is not null and p_size is not null) or (l.rent_sek is not null and p_rent is not null))
		and not exists (
			select 1 from public.listing_source s
			where s.listing_id = l.id and s.source = any (p_sources)
		)
	order by abs(l.rent_sek - p_rent) nulls last, l.first_seen_at, l.id
	limit 1;
$$;

revoke all on function private.find_duplicate(uuid, text[], text, numeric, numeric, integer, uuid) from public;

-- Moves everything of listing p_from onto listing p_into and deletes p_from:
-- sources, status history, notes, "not interested", alerts, and images when
-- p_into has none. Details p_into lacks are taken from p_from.
create function private.merge_listings(p_into uuid, p_from uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_from public.listing;
begin
	select * into v_from from public.listing where id = p_from;
	if v_from.id is null or p_into = p_from then
		return;
	end if;

	update public.listing_source set listing_id = p_into where listing_id = p_from;
	update public.listing_status set listing_id = p_into where listing_id = p_from;
	update public.listing_note set listing_id = p_into where listing_id = p_from;

	insert into public.listing_hidden (listing_id, household_id, hidden_by, hidden_at)
	select p_into, household_id, hidden_by, hidden_at
	from public.listing_hidden where listing_id = p_from
	on conflict (listing_id) do nothing;

	update public.alert a set listing_id = p_into
	where a.listing_id = p_from
		and not exists (select 1 from public.alert b where b.listing_id = p_into and b.user_id = a.user_id);

	if not exists (select 1 from public.listing_image where listing_id = p_into) then
		update public.listing_image set listing_id = p_into where listing_id = p_from;
	end if;

	update public.listing l set
		title = coalesce(l.title, v_from.title),
		description = coalesce(l.description, v_from.description),
		address = coalesce(l.address, v_from.address),
		area = coalesce(l.area, v_from.area),
		lat = coalesce(l.lat, v_from.lat),
		lng = coalesce(l.lng, v_from.lng),
		type = case when l.type = 'other' then v_from.type else l.type end,
		rooms = coalesce(l.rooms, v_from.rooms),
		size_m2 = coalesce(l.size_m2, v_from.size_m2),
		rent_sek = coalesce(l.rent_sek, v_from.rent_sek),
		utilities_sek = coalesce(l.utilities_sek, v_from.utilities_sek),
		balcony = coalesce(l.balcony, v_from.balcony),
		garden = coalesce(l.garden, v_from.garden),
		build_year = coalesce(l.build_year, v_from.build_year),
		renovation_year = coalesce(l.renovation_year, v_from.renovation_year),
		available_from = coalesce(l.available_from, v_from.available_from),
		available_to = coalesce(l.available_to, v_from.available_to),
		closes_at = coalesce(l.closes_at, v_from.closes_at),
		contract_type = case when l.contract_type = 'unknown' then v_from.contract_type else l.contract_type end,
		furnished = coalesce(l.furnished, v_from.furnished),
		first_seen_at = least(l.first_seen_at, v_from.first_seen_at),
		last_seen_at = greatest(l.last_seen_at, v_from.last_seen_at),
		removed_at = case when l.removed_at is null or v_from.removed_at is null then null
			else greatest(l.removed_at, v_from.removed_at) end
	where l.id = p_into;

	delete from public.listing where id = p_from;
end;
$$;

revoke all on function private.merge_listings(uuid, uuid) from public;

-- Merges every household's duplicates: each listing, newest first, goes into
-- an older listing of the same home that shares none of its sources. Run once
-- below for the listings saved before duplicate detection; returns how many
-- listings were merged away.
create function private.merge_all_duplicates()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_id uuid;
	v_row record;
	v_into uuid;
	v_merged integer := 0;
begin
	for v_id in
		select l.id from public.listing l order by l.first_seen_at desc, l.id desc
	loop
		-- Read now: earlier merges may have changed or deleted it.
		select l.id, l.household_id, l.address, l.rooms, l.size_m2, l.rent_sek,
			array(select s.source from public.listing_source s where s.listing_id = l.id) as sources
		into v_row
		from public.listing l where l.id = v_id;
		continue when not found;

		v_into := private.find_duplicate(
			v_row.household_id, v_row.sources, v_row.address,
			v_row.rooms, v_row.size_m2, v_row.rent_sek, v_row.id
		);
		if v_into is not null then
			perform private.merge_listings(v_into, v_row.id);
			v_merged := v_merged + 1;
		end if;
	end loop;
	return v_merged;
end;
$$;

revoke all on function private.merge_all_duplicates() from public;

select private.merge_all_duplicates();

-- ---------------------------------------------------------------------------
-- Ingest with duplicate detection
-- ---------------------------------------------------------------------------

-- Saves one successful run of one source for one household (or for every
-- household when p_household is null).
--
-- For each listing in the run:
-- - known from this source: its source row is marked seen; the listing is
--   updated in full when this source is its main one (the oldest of its
--   sources still listing it, and the listing was not entered by hand),
--   otherwise only details it lacks are filled in;
-- - the same home already listed from another source (private.find_duplicate):
--   this source is added to that listing, and missing details filled in;
-- - otherwise a new listing.
-- Afterwards this source's listings that the run did not return are marked
-- removed at this source, and a listing is marked removed when none of its
-- sources lists it any more (manual and Facebook sources always do).
--
-- p_listings is a JSON array of objects with the listing columns plus
-- external_id, url, posted_at, images (array of URLs) and raw.
-- Returns {"found": n, "new": n}, where new counts listings, not households;
-- a listing merged into an existing one is not new.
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
	v_new integer := 0;
	v_new_here integer;
	v_found integer := coalesce(jsonb_array_length(p_listings), 0);
begin
	if p_source not in ('qasa', 'simrishamns_bostader', 'boio') then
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
			select listing_id into v_listing_id
			from public.listing_source
			where household_id = v_household
				and source = p_source
				and external_id = v_item ->> 'external_id';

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
					last_seen_at
				)
				values (
					v_listing_id,
					v_household,
					p_source,
					v_item ->> 'external_id',
					v_item ->> 'url',
					(v_item ->> 'posted_at')::timestamptz,
					v_item -> 'raw',
					v_now
				);
			else
				update public.listing_source set
					url = v_item ->> 'url',
					posted_at = (v_item ->> 'posted_at')::timestamptz,
					raw_payload = v_item -> 'raw',
					last_seen_at = v_now,
					removed_at = null
				where household_id = v_household
					and source = p_source
					and external_id = v_item ->> 'external_id';
			end if;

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
					lat = coalesce(l.lat, (v_item ->> 'lat')::double precision),
					lng = coalesce(l.lng, (v_item ->> 'lng')::double precision),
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

revoke all on function public.ingest_listings(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ingest_listings(text, jsonb, uuid) to service_role;
