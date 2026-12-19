-- Listings, their sources and images, and fetch runs (spec 5, 6, 7.2, 8).
--
-- Listings belong to a household, like all shared data. Fetched listings are
-- written by public.ingest_listings(), which only the fetch endpoint (service
-- role) may call; household members add their own with manual entry (7.2,
-- Facebook paste included).
--
-- Scores are not stored: the app computes them on read from each user's
-- slider weights, so moving a slider re-ranks the list at once (spec 6).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.listing (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,

	title text check (title is null or char_length(title) <= 300),
	description text check (description is null or char_length(description) <= 20000),
	address text check (address is null or char_length(address) <= 300),
	-- Town or district, e.g. "Simrishamn" or "Gärsnäs".
	area text check (area is null or char_length(area) <= 200),
	lat double precision check (lat is null or lat between -90 and 90),
	lng double precision check (lng is null or lng between -180 and 180),

	type text not null default 'other' check (type in ('apartment', 'house', 'room', 'other')),
	rooms numeric(3, 1) check (rooms is null or rooms between 0 and 50),
	size_m2 numeric(6, 1) check (size_m2 is null or size_m2 between 0 and 10000),
	rent_sek integer check (rent_sek is null or rent_sek between 0 and 1000000),
	-- Monthly cost of electricity and heating when the listing states it (spec 4).
	utilities_sek integer check (utilities_sek is null or utilities_sek between 0 and 100000),
	-- Null when unknown.
	balcony boolean,
	garden boolean,
	build_year smallint check (build_year is null or build_year between 1000 and 2200),
	renovation_year smallint check (renovation_year is null or renovation_year between 1000 and 2200),

	available_from date,
	-- End of a time-limited contract; null for "until further notice".
	available_to date,
	-- Last day to apply, when the source states it (used by reminders, 7.7).
	closes_at date,
	contract_type text not null default 'unknown'
		check (contract_type in ('first_hand', 'second_hand', 'unknown')),
	furnished boolean,

	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now(),
	-- Set when the listing disappears from every source it came from (spec 5).
	removed_at timestamptz,
	-- The member who entered it by hand; null for fetched listings.
	created_by uuid references auth.users (id) on delete set null,
	updated_at timestamptz not null default now()
);

comment on table public.listing is
	'A rental listing seen by a household, fetched from a source or entered by hand.';

create index listing_household_id_idx on public.listing (household_id);

create table public.listing_source (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	-- Copied from the listing so policies and the unique key need no join.
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	source text not null check (source in ('manual', 'facebook', 'qasa', 'simrishamns_bostader')),
	-- The source's own id; for manual entries a generated one.
	external_id text not null default gen_random_uuid()::text,
	url text check (url is null or (url ~ '^https?://' and char_length(url) <= 2000)),
	posted_at timestamptz,
	raw_payload jsonb,
	created_at timestamptz not null default now(),
	unique (household_id, source, external_id)
);

comment on table public.listing_source is
	'Where a listing came from. One listing can have several sources once duplicates are merged.';

create index listing_source_listing_id_idx on public.listing_source (listing_id);

create table public.listing_image (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- Images are stored by URL, not copied (spec 5).
	url text not null check (url ~ '^https://' and char_length(url) <= 2000),
	position smallint not null default 0
);

create index listing_image_listing_id_idx on public.listing_image (listing_id, position);

create table public.scrape_run (
	id uuid primary key default gen_random_uuid(),
	source text not null,
	started_at timestamptz not null default now(),
	finished_at timestamptz,
	found integer,
	new integer,
	errors text
);

comment on table public.scrape_run is
	'One run of one source adapter, for the source health status (spec 5). Holds no personal data.';

create index scrape_run_source_started_idx on public.scrape_run (source, started_at desc);

create trigger listing_set_updated_at
	before update on public.listing
	for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Ingest (called by the fetch endpoint with the secret key)
-- ---------------------------------------------------------------------------

-- Saves one successful run of one source for every household: new listings
-- are added, known ones updated and marked seen, and listings from this source
-- that were not in the run are marked removed at source. A listing that also
-- has another source (for example a manual one) is not marked removed.
--
-- p_listings is a JSON array of objects with the listing columns plus
-- external_id, url, posted_at, images (array of URLs) and raw.
-- Returns {"found": n, "new": n}, where new counts listings, not households.
create function public.ingest_listings(p_source text, p_listings jsonb)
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

	for v_household in select id from public.household loop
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

revoke all on function public.ingest_listings(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_listings(text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.listing enable row level security;
alter table public.listing_source enable row level security;
alter table public.listing_image enable row level security;
alter table public.scrape_run enable row level security;

revoke all on public.listing, public.listing_source, public.listing_image, public.scrape_run
	from anon, authenticated;

-- listing: members read their household's listings and add, edit and delete
-- their own manual ones. Fetched listings are kept up to date by the fetch job.
grant select, delete on public.listing to authenticated;
grant insert (
	title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek, utilities_sek,
	balcony, garden, build_year, renovation_year, available_from, available_to, closes_at,
	contract_type, furnished, created_by
) on public.listing to authenticated;
grant update (
	title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek, utilities_sek,
	balcony, garden, build_year, renovation_year, available_from, available_to, closes_at,
	contract_type, furnished
) on public.listing to authenticated;

create policy "Members can read their household's listings"
	on public.listing for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add listings by hand"
	on public.listing for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and created_by = (select auth.uid())
	);

create policy "Members can edit manual listings"
	on public.listing for update to authenticated
	using (household_id = (select private.current_household_id()) and created_by is not null)
	with check (household_id = (select private.current_household_id()));

create policy "Members can delete manual listings"
	on public.listing for delete to authenticated
	using (household_id = (select private.current_household_id()) and created_by is not null);

-- listing_source: members read them and add the manual or Facebook source of a
-- listing they entered.
grant select on public.listing_source to authenticated;
grant insert (listing_id, source, url, posted_at) on public.listing_source to authenticated;

create policy "Members can read their household's listing sources"
	on public.listing_source for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add sources to manual listings"
	on public.listing_source for insert to authenticated
	with check (
		household_id = (select private.current_household_id())
		and source in ('manual', 'facebook')
		and exists (
			select 1 from public.listing l
			where l.id = listing_id
				and l.household_id = (select private.current_household_id())
				and l.created_by is not null
		)
	);

-- listing_image: read only for members.
grant select on public.listing_image to authenticated;

create policy "Members can read their household's listing images"
	on public.listing_image for select to authenticated
	using (household_id = (select private.current_household_id()));

-- scrape_run: no personal data; signed-in users may read it for source health.
grant select on public.scrape_run to authenticated;

create policy "Signed-in users can read fetch runs"
	on public.scrape_run for select to authenticated
	using (true);

-- The fetch endpoint uses the secret key (service_role), which bypasses RLS
-- but still needs table privileges.
grant select, insert, update on public.scrape_run to service_role;
grant select on public.household to service_role;
