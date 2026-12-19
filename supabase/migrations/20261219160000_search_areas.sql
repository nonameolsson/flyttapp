-- Search areas (spec 7.10): each household chooses its own towns, so the app
-- works for any town and for several households in one installation.
--
-- An area has a name, a center point (distance scoring, spec 6), the Qasa area
-- it searches (null: don't search Qasa there) and the local landlords whose
-- sites cover it. The hourly fetch runs each source once per distinct area,
-- and each household receives only the listings for its own areas.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.search_area (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	name text not null check (char_length(btrim(name)) between 1 and 100),
	center_lat double precision not null check (center_lat between -90 and 90),
	center_lng double precision not null check (center_lng between -180 and 180),
	-- Qasa's area id, e.g. "se/simrishamn"; null when Qasa is not searched.
	qasa_area text check (qasa_area ~ '^[a-z]{2}/[a-z0-9_-]{1,100}$'),
	-- Names of the local landlord adapters to run for this area. The fetch job
	-- ignores names it does not know, so adding a landlord needs no migration.
	landlords text[] not null default '{}'
		check (cardinality(landlords) <= 20 and array_position(landlords, null) is null),
	created_at timestamptz not null default now()
);

comment on table public.search_area is
	'A town or area a household searches in (spec 7.10): its center, Qasa area and local landlords.';

create index search_area_household_id_idx on public.search_area (household_id);

-- A household can have at most ten areas, which keeps the hourly fetch modest.
create function private.check_search_area_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (select count(*) from public.search_area where household_id = new.household_id) >= 10 then
		raise exception 'too_many_areas' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

create trigger search_area_limit
	before insert on public.search_area
	for each row execute function private.check_search_area_limit();

-- Households that existed before areas were settings searched Simrishamn, the
-- first town, with Qasa and Simrishamns Bostäder. Keep that for them.
insert into public.search_area (household_id, name, center_lat, center_lng, qasa_area, landlords)
select id, 'Simrishamn', 55.5565, 14.3532, 'se/simrishamn', array['simrishamns_bostader']
from public.household;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.search_area enable row level security;

revoke all on public.search_area from anon, authenticated;
grant select, delete on public.search_area to authenticated;
grant insert (name, center_lat, center_lng, qasa_area, landlords) on public.search_area to authenticated;
grant update (name, center_lat, center_lng, qasa_area, landlords) on public.search_area to authenticated;

create policy "Members can read their household's search areas"
	on public.search_area for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add search areas"
	on public.search_area for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can edit their household's search areas"
	on public.search_area for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's search areas"
	on public.search_area for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- Ingest per household
-- ---------------------------------------------------------------------------

-- Same as before, but the fetch job now passes the household, since each
-- household has its own areas. Without p_household it saves for every
-- household, as before (kept so a deploy can follow the migration safely).
drop function public.ingest_listings(text, jsonb);

-- Saves one successful run of one source for one household (or for every
-- household when p_household is null): new listings are added, known ones
-- updated and marked seen, and listings from this source that were not in the
-- run are marked removed at source. A listing that also
-- has another source (for example a manual one) is not marked removed.
--
-- p_listings is a JSON array of objects with the listing columns plus
-- external_id, url, posted_at, images (array of URLs) and raw.
-- Returns {"found": n, "new": n}, where new counts listings, not households.
create function public.ingest_listings(p_source text, p_listings jsonb, p_household uuid default null)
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
	v_new integer := 0;
	v_new_here integer;
	v_found integer := coalesce(jsonb_array_length(p_listings), 0);
begin
	if p_source not in ('qasa', 'simrishamns_bostader') then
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

				insert into public.listing_source (
					listing_id, household_id, source, external_id, url, posted_at, raw_payload
				)
				values (
					v_listing_id,
					v_household,
					p_source,
					v_item ->> 'external_id',
					v_item ->> 'url',
					(v_item ->> 'posted_at')::timestamptz,
					v_item -> 'raw'
				);

				v_new_here := v_new_here + 1;
			else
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

				update public.listing_source set
					url = v_item ->> 'url',
					posted_at = (v_item ->> 'posted_at')::timestamptz,
					raw_payload = v_item -> 'raw'
				where household_id = v_household
					and source = p_source
					and external_id = v_item ->> 'external_id';

				delete from public.listing_image where listing_id = v_listing_id;
			end if;

			insert into public.listing_image (listing_id, household_id, url, position)
			select v_listing_id, v_household, image.url, (image.ordinality - 1)::smallint
			from jsonb_array_elements_text(coalesce(v_item -> 'images', '[]'::jsonb))
				with ordinality as image (url, ordinality)
			where image.url ~ '^https://'
			limit 20;
		end loop;

		-- Listings from this source that the run no longer returned.
		update public.listing l set removed_at = v_now
		where l.household_id = v_household
			and l.removed_at is null
			and l.last_seen_at < v_now
			and exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source = p_source
			)
			and not exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source <> p_source
			);

		v_new := greatest(v_new, v_new_here);
	end loop;

	return jsonb_build_object('found', v_found, 'new', v_new);
end;
$$;

revoke all on function public.ingest_listings(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ingest_listings(text, jsonb, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Alerts score with the household's areas
-- ---------------------------------------------------------------------------

-- As in 20261219140000_push_alerts.sql, plus each member's household areas,
-- so the distance factor and radius filter match what the feed shows.
create or replace function public.pending_alerts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'preferences', to_jsonb(up),
			'subscriptions', subs.list,
			'listings', listings.list,
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select
				jsonb_agg(jsonb_build_object(
					'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
				)) as list,
				min(s.created_at) as since
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and l.first_seen_at >= greatest(now() - interval '3 days', subs.since)
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and not exists (
					select 1 from public.alert a where a.listing_id = l.id and a.user_id = p.id
				)
		) listings
		where p.household_id is not null
			and subs.list is not null
			and listings.list is not null
	) recipients;
$$;
