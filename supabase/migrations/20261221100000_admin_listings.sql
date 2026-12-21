-- Admin > Annonser (issue #121): look up a listing by id or source URL, and
-- fix it without SQL. An admin can mark a broken listing as removed (and undo
-- it), and split a source off a listing that duplicate detection
-- (private.find_duplicate()) merged with a different home.
--
-- Like the rest of the admin functions (see 20261219220000_admin.sql), these
-- check private.is_admin() first and never return households' statuses,
-- notes, ratings or finances, nor which households a listing belongs to:
-- only how many households have the same home.
--
-- Safe to apply while the current app runs: it adds a column, a trigger that
-- only acts on rows with that column set, and new functions.

-- ---------------------------------------------------------------------------
-- Removed by an admin
-- ---------------------------------------------------------------------------

alter table public.listing add column removed_by_admin_at timestamptz;

comment on column public.listing.removed_by_admin_at is
	'Set when an admin marked the listing as removed; it then stays removed even when a source still lists it.';

-- ingest_listings() clears removed_at whenever a source returns the listing.
-- An admin's removal must outlast that, so a listing with removed_by_admin_at
-- keeps its removed_at.
create function private.keep_admin_removal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if new.removed_by_admin_at is not null and new.removed_at is null then
		new.removed_at := coalesce(old.removed_at, new.removed_by_admin_at);
	end if;
	return new;
end;
$$;

create trigger listing_keep_admin_removal
	before update on public.listing
	for each row execute function private.keep_admin_removal();

-- ---------------------------------------------------------------------------
-- Looking up
-- ---------------------------------------------------------------------------

-- The listings whose id appears in p_query (a bare id or a link to
-- /listings/<id>) or one of whose sources has p_query as its URL (a trailing
-- slash ignored). At most 20, newest first. Each comes with its sources and
-- the number of households that have the same home (the same source and
-- external id), never which households.
create function public.admin_find_listings(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_query text := btrim(coalesce(p_query, ''));
	v_ids uuid[];
begin
	perform private.require_admin();
	if v_query = '' then
		return '[]'::jsonb;
	end if;

	select coalesce(array_agg(m[1]::uuid), '{}') into v_ids
	from regexp_matches(
		lower(v_query),
		'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})',
		'g'
	) m;

	return coalesce((
		select jsonb_agg(jsonb_build_object(
			'id', l.id,
			'title', l.title,
			'address', l.address,
			'area', l.area,
			'type', l.type,
			'rooms', l.rooms,
			'size_m2', l.size_m2,
			'rent_sek', l.rent_sek,
			'entered_by_hand', l.created_by is not null,
			'first_seen_at', l.first_seen_at,
			'last_seen_at', l.last_seen_at,
			'removed_at', l.removed_at,
			'removed_by_admin_at', l.removed_by_admin_at,
			'sources', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'id', s.id,
					'source', s.source,
					'external_id', s.external_id,
					'url', s.url,
					'first_seen_at', s.created_at,
					'last_seen_at', s.last_seen_at,
					'removed_at', s.removed_at
				) order by s.created_at, s.id), '[]'::jsonb)
				from public.listing_source s
				where s.listing_id = l.id
			),
			'households', (
				select count(distinct other.household_id)
				from public.listing_source own
				join public.listing_source other
					on other.source = own.source and other.external_id = own.external_id
				where own.listing_id = l.id
			)
		) order by l.first_seen_at desc)
		from (
			select l.*
			from public.listing l
			where l.id = any (v_ids)
				or exists (
					select 1 from public.listing_source s
					where s.listing_id = l.id
						and rtrim(s.url, '/') = rtrim(v_query, '/')
				)
			order by l.first_seen_at desc
			limit 20
		) l
	), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_find_listings(text) from public, anon;
grant execute on function public.admin_find_listings(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Fixing
-- ---------------------------------------------------------------------------

-- Marks a listing as removed, for good: the hourly fetch does not bring it
-- back. Members still see it as removed, with their status and notes.
create function public.admin_remove_listing(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	update public.listing set
		removed_by_admin_at = now(),
		removed_at = coalesce(removed_at, now())
	where id = p_listing;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.admin_remove_listing(uuid) from public, anon;
grant execute on function public.admin_remove_listing(uuid) to authenticated;

-- Undoes admin_remove_listing(): the listing is live again if a source still
-- lists it, and stays removed otherwise.
create function public.admin_restore_listing(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();
	update public.listing l set
		removed_by_admin_at = null,
		removed_at = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			) then null
			else l.removed_at
		end
	where l.id = p_listing;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.admin_restore_listing(uuid) from public, anon;
grant execute on function public.admin_restore_listing(uuid) to authenticated;

-- Moves one source off a listing into a listing of its own, in the same
-- household, and returns the new listing's id. The new listing starts as a
-- copy of the old one's details and images; the source's next fetch writes
-- its own (it is the new listing's main source). Statuses, notes, ratings
-- and "not interested" stay with the old listing, and the new one never
-- alerts. The hourly fetch keeps the source with its new listing, since it
-- finds it by source and external id before looking for duplicates.
create function public.admin_split_listing_source(p_source uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_source public.listing_source;
	v_old public.listing;
	v_by_hand boolean;
	v_new uuid;
begin
	perform private.require_admin();

	select * into v_source from public.listing_source where id = p_source for update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	select * into v_old from public.listing where id = v_source.listing_id for update;
	if (select count(*) from public.listing_source where listing_id = v_old.id) < 2 then
		raise exception 'only_source' using errcode = '22023';
	end if;

	v_by_hand := v_source.source in ('manual', 'facebook');

	insert into public.listing (
		household_id, title, description, address, area, lat, lng, type, rooms, size_m2,
		rent_sek, utilities_sek, balcony, garden, build_year, renovation_year,
		available_from, available_to, closes_at, contract_type, furnished,
		first_seen_at, last_seen_at, removed_at, created_by, alerts_skipped
	)
	values (
		v_old.household_id, v_old.title, v_old.description, v_old.address, v_old.area,
		v_old.lat, v_old.lng, v_old.type, v_old.rooms, v_old.size_m2, v_old.rent_sek,
		v_old.utilities_sek, v_old.balcony, v_old.garden, v_old.build_year,
		v_old.renovation_year, v_old.available_from, v_old.available_to, v_old.closes_at,
		v_old.contract_type, v_old.furnished,
		v_source.created_at,
		coalesce(v_source.last_seen_at, v_source.created_at),
		v_source.removed_at,
		case when v_by_hand then v_old.created_by end,
		true
	)
	returning id into v_new;

	insert into public.listing_image (listing_id, household_id, url, position)
	select v_new, i.household_id, i.url, i.position
	from public.listing_image i
	where i.listing_id = v_old.id;

	update public.listing_source set listing_id = v_new where id = v_source.id;

	-- The old listing: no longer entered by hand once its hand-entered
	-- sources are gone (so its fetched source keeps it up to date), and
	-- removed once none of its sources lists it.
	update public.listing l set
		created_by = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.source in ('manual', 'facebook')
			) then l.created_by
		end,
		removed_at = case
			when exists (
				select 1 from public.listing_source s
				where s.listing_id = l.id and s.removed_at is null
			) then l.removed_at
			else coalesce(l.removed_at, now())
		end
	where l.id = v_old.id;

	return v_new;
end;
$$;

revoke all on function public.admin_split_listing_source(uuid) from public, anon;
grant execute on function public.admin_split_listing_source(uuid) to authenticated;
