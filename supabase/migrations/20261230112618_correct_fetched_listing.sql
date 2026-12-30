-- An admin can correct the street address and the position of a fetched home
-- (spec 5), for one the address lookup does not find or a source gives wrong.
-- The correction is kept on every household's copy of the home, and
-- private.fill_listing_position() puts it back whenever a fetch writes the
-- source's own values. A position given for an address with a house number is
-- also saved in geocoded_address, so the next home there gets it.
--
-- Safe to apply while the current app runs: new nullable columns, a wider
-- check, functions replaced with the same arguments (admin_find_listings()
-- answers with more keys), and one new function.

alter table public.listing
	add column corrected_at timestamptz,
	add column corrected_from text,
	add column corrected_address text check (char_length(corrected_address) between 1 and 200),
	add column corrected_lat double precision check (corrected_lat between -90 and 90),
	add column corrected_lng double precision check (corrected_lng between -180 and 180),
	add constraint listing_correction_check check (
		(corrected_lat is null) = (corrected_lng is null)
		and (corrected_at is not null) = (corrected_address is not null or corrected_lat is not null)
		and (corrected_at is not null or corrected_from is null)
	);

comment on column public.listing.corrected_at is
	'When an admin corrected the address or position of this fetched home (spec 5). Null: not corrected.';
comment on column public.listing.corrected_from is
	'The address the source gave when the home was corrected. Another one from the source drops the correction.';

alter table public.admin_action drop constraint admin_action_action_check;
alter table public.admin_action add constraint admin_action_action_check check (action in (
	'create_household', 'remove_household', 'cancel_invitation',
	'add_search_area', 'update_search_area', 'remove_search_area',
	'add_landlord', 'update_landlord', 'remove_landlord',
	'add_suggested_landlord', 'decline_landlord_suggestion',
	'remove_listing', 'restore_listing', 'split_listing',
	'correct_listing', 'undo_listing_correction',
	'add_admin', 'remove_admin', 'set_ai_enabled',
	'pause_source', 'resume_source'
));

-- As in 20261223095419_reject_position.sql, plus the correction.
create or replace function private.fill_listing_position()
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

	-- An admin's correction stays through the fetch, which writes the source's own
	-- address and position every hour. When the source gives an address that is
	-- neither what it gave then nor the corrected one, the correction is about
	-- something else and goes.
	if tg_op = 'UPDATE' and new.corrected_at is not null
		and new.corrected_at is not distinct from old.corrected_at
	then
		if new.address is null
			or private.normalize_address(new.address)
				is not distinct from private.normalize_address(new.corrected_from)
			or private.normalize_address(new.address)
				is not distinct from private.normalize_address(new.corrected_address)
		then
			new.address := coalesce(new.corrected_address, new.address);
		else
			new.corrected_at := null;
			new.corrected_from := null;
			new.corrected_address := null;
			new.corrected_lat := null;
			new.corrected_lng := null;
		end if;
	end if;
	-- A position an admin gave wins over the source's and a looked-up one.
	if new.corrected_lat is not null then
		new.lat := new.corrected_lat;
		new.lng := new.corrected_lng;
		new.position_looked_up := false;
		new.position_rejected_at := null;
		return new;
	end if;

	-- The mark is about one address: another one is looked up again.
	if tg_op = 'UPDATE' and new.position_rejected_at is not null
		and (private.geocode_key(new.address), private.geocode_town(new.area))
			is distinct from (private.geocode_key(old.address), private.geocode_town(old.area))
	then
		new.position_rejected_at := null;
	end if;

	-- Left empty for a home whose looked-up position a member removed.
	if new.position_rejected_at is null then
		select * into v_found
		from public.geocoded_address g
		where g.address_key = private.geocode_key(new.address)
			and g.town_key = private.geocode_town(new.area)
			and g.lat is not null;
	end if;

	if new.lat is null or new.lng is null then
		-- A position a source stated stays while the address does: the main
		-- source writes none every hour, also when another source gave one.
		if tg_op = 'UPDATE' and old.lat is not null and not old.position_looked_up
			and old.corrected_lat is null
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

create or replace trigger listing_fill_position_moved
	before update of lat, lng, address, area, position_rejected_at, corrected_at on public.listing
	for each row execute function private.fill_listing_position();

-- Corrects a fetched home in every household that has it. An empty address, or
-- the source's own, leaves the address as the source gives it; no position
-- leaves that to the source and the lookup. With neither, the correction is
-- undone. What is left to the source is back at the next fetch at the latest.
create function public.admin_correct_listing(
	p_listing uuid,
	p_address text,
	p_lat double precision,
	p_lng double precision
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_listing public.listing;
	v_from text;
	v_address text := nullif(btrim(coalesce(p_address, '')), '');
	v_corrected boolean;
	v_key text;
begin
	perform private.require_admin();

	select * into v_listing from public.listing where id = p_listing for update;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	if v_listing.created_by is not null then
		raise exception 'entered_by_hand' using errcode = '22023';
	end if;
	if (p_lat is null) <> (p_lng is null) or char_length(v_address) > 200 then
		raise exception 'invalid_correction' using errcode = '22023';
	end if;

	v_from := case when v_listing.corrected_at is null
		then v_listing.address else v_listing.corrected_from end;
	if v_address is not distinct from v_from then
		v_address := null;
	end if;
	v_corrected := v_address is not null or p_lat is not null;
	if not v_corrected and v_listing.corrected_at is null then
		return;
	end if;

	-- The answer the last correction gave the address goes with it.
	delete from public.geocoded_address g
	where g.address_key = private.geocode_key(v_listing.address)
		and g.town_key = private.geocode_town(v_listing.area)
		and g.lat = v_listing.corrected_lat and g.lng = v_listing.corrected_lng;

	update public.listing l set
		corrected_at = case when v_corrected then clock_timestamp() end,
		corrected_from = case when v_corrected then v_from end,
		corrected_address = v_address,
		corrected_lat = p_lat,
		corrected_lng = p_lng,
		address = coalesce(v_address, v_from),
		-- Only a position the source itself gave is still true.
		lat = case when l.corrected_lat is null and not l.position_looked_up then l.lat end,
		lng = case when l.corrected_lat is null and not l.position_looked_up then l.lng end
	where l.created_by is null
		and (l.id = p_listing or exists (
			select 1 from public.listing_source own
			join public.listing_source other
				on other.source = own.source and other.external_id = own.external_id
			where own.listing_id = p_listing and other.listing_id = l.id
		));

	v_key := private.geocode_key(coalesce(v_address, v_from));
	if p_lat is not null and v_key ~ '\d' then
		perform public.save_geocoded_address(
			v_key, private.geocode_town(v_listing.area), p_lat, p_lng
		);
	end if;

	perform private.log_admin_action(
		case when v_corrected then 'correct_listing' else 'undo_listing_correction' end,
		p_listing::text
	);
end;
$$;

revoke all on function public.admin_correct_listing(uuid, text, double precision, double precision)
	from public, anon;
grant execute on function public.admin_correct_listing(uuid, text, double precision, double precision)
	to authenticated;

-- As in 20261222171231_admin_search_and_towns.sql, plus the position and the
-- correction; a home is also found by the address the source gave.
create or replace function public.admin_find_listings(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_query text := btrim(coalesce(p_query, ''));
	v_ids uuid[];
	v_text text;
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

	-- Anything that is neither an id nor a link is looked for as text.
	if v_ids = '{}' and v_query !~ '://' and length(v_query) >= 3 then
		v_text := lower(v_query);
	end if;

	return coalesce((
		select jsonb_agg(jsonb_build_object(
			'id', l.id,
			'title', l.title,
			'address', l.address,
			'area', l.area,
			'lat', l.lat,
			'lng', l.lng,
			'position_looked_up', l.position_looked_up,
			-- What an admin corrected; null when nothing is.
			'correction', case when l.corrected_at is not null then jsonb_build_object(
				'from', l.corrected_from,
				'address', l.corrected_address,
				'lat', l.corrected_lat,
				'lng', l.corrected_lng
			) end,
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
				or (
					v_text is not null
					and l.created_by is null
					and (
						position(v_text in lower(l.address)) > 0
						or position(v_text in lower(l.title)) > 0
						or position(v_text in lower(l.corrected_from)) > 0
					)
				)
			order by l.first_seen_at desc
			limit 20
		) l
	), '[]'::jsonb);
end;
$$;

-- As in 20261221205019_admin_action_log.sql, naming corrected listings too.
create or replace function public.admin_actions(p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	perform private.require_admin();

	return coalesce((
		select jsonb_agg(jsonb_build_object(
			'id', l.id,
			'created_at', l.created_at,
			'action', l.action,
			'admin_name', (
				select coalesce(p.display_name, p.email) from public.profile p where p.id = l.admin_id
			),
			'target_id', l.target_id,
			'target_name', case
				when l.action in ('create_household', 'remove_household', 'cancel_invitation') then
					(select h.name from public.household h where h.id::text = l.target_id)
				when l.action in ('add_search_area', 'update_search_area', 'remove_search_area') then
					(select a.name from public.search_area a where a.id::text = l.target_id)
				when l.action in (
					'add_landlord', 'update_landlord', 'remove_landlord', 'add_suggested_landlord'
				) then
					(select o.name from public.landlord o where o.id = l.target_id)
				when l.action = 'decline_landlord_suggestion' then
					(select s.name from public.landlord_suggestion s where s.id::text = l.target_id)
				when l.action in (
					'remove_listing', 'restore_listing', 'split_listing',
					'correct_listing', 'undo_listing_correction'
				) then
					(select coalesce(b.title, b.address) from public.listing b where b.id::text = l.target_id)
				when l.action in ('add_admin', 'remove_admin') then
					(select coalesce(p.display_name, p.email) from public.profile p
						where p.id::text = l.target_id)
			end,
			'household_name', (
				select h.name from public.household h where h.id::text = l.details ->> 'household_id'
			),
			'details', l.details
		) order by l.created_at desc, l.id)
		from (
			select * from public.admin_action
			order by created_at desc, id
			limit least(greatest(coalesce(p_limit, 20), 1), 101)
			offset greatest(coalesce(p_offset, 0), 0)
		) l
	), '[]'::jsonb);
end;
$$;

-- The lookup now also takes a building's number range ("18-20") and an
-- entrance ("104 A" for 104), so what was not found is asked for once more.
delete from public.geocoded_address where lat is null;
