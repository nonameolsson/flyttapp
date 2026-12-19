-- Landlord adapters without a migration each (spec 5, 7.10), and MKB.
--
-- Until now every source name was listed in the database: in the check on
-- listing_source.source and in ingest_listings(). Adding a landlord adapter
-- (here MKB Fastighets AB in Malmö) would need a migration every time. Now a
-- fetched source is Qasa, Boio, or any landlord in the catalog
-- (public.landlord), and listing_source.source only has to look like a
-- landlord id. Which landlords the app actually fetches is still decided by
-- the app (LANDLORD_ADAPTERS).
--
-- Safe to apply while the current app runs: it only accepts more source
-- names, and ingest_listings() is otherwise unchanged.

alter table public.listing_source drop constraint listing_source_source_check;
alter table public.listing_source add constraint listing_source_source_check
	check (
		source in ('manual', 'facebook', 'qasa', 'boio')
		or source ~ '^[a-z0-9][a-z0-9_]{1,59}$'
	);

-- MKB is already in production's catalog (added on the admin page); this
-- makes sure every database has it.
insert into public.landlord (id, name, municipality, website)
values ('mkb_fastighets_ab', 'MKB Fastighets AB', 'Malmö', 'https://www.mkbfastighet.se')
on conflict (id) do nothing;

-- Same as before, except which sources it accepts.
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
