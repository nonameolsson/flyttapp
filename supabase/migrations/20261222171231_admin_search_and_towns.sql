-- Admin > Annonser finds a home by its address or title too, and Admin >
-- Hushåll picks an area's town from the list, as members do (spec 7.10).
--
-- The app already running is fine with this: it calls the same functions with
-- the arguments it knows, and the new ones have defaults.

-- By id, link in the app, a source's URL, or part of the address or title.
-- Homes someone entered by hand are found by id or link only: their text is
-- the household's own.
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
					)
				)
			order by l.first_seen_at desc
			limit 20
		) l
	), '[]'::jsonb);
end;
$$;

-- Now with the town each area was picked from.
create or replace function public.admin_overview()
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
			'id', h.id,
			'name', h.name,
			'created_at', h.created_at,
			'members', coalesce((
				select jsonb_agg(jsonb_build_object(
					'email', p.email, 'display_name', p.display_name,
					'admin', exists (select 1 from public.app_admin a where a.user_id = p.id)
				) order by p.created_at)
				from public.profile p where p.household_id = h.id
			), '[]'::jsonb),
			'invitations', coalesce((
				select jsonb_agg(jsonb_build_object('email', i.email, 'created_at', i.created_at)
					order by i.created_at)
				from public.household_invitation i
				where i.household_id = h.id and i.accepted_at is null
			), '[]'::jsonb),
			'areas', coalesce((
				select jsonb_agg(jsonb_build_object(
					'id', s.id, 'name', s.name, 'center_lat', s.center_lat,
					'center_lng', s.center_lng, 'qasa_area', s.qasa_area, 'landlords', s.landlords,
					'town_id', s.town_id
				) order by s.created_at)
				from public.search_area s where s.household_id = h.id
			), '[]'::jsonb),
			'listings', (
				select count(*) from public.listing l
				where l.household_id = h.id and l.removed_at is null
			),
			'last_listing_at', (
				select max(l.first_seen_at) from public.listing l where l.household_id = h.id
			)
		) order by h.created_at)
		from public.household h
	), '[]'::jsonb);
end;
$$;

-- One more argument makes a new function, so the old one goes first.
drop function public.admin_add_search_area(uuid, text, double precision, double precision, text, text[]);
create function public.admin_add_search_area(
	p_household uuid,
	p_name text,
	p_center_lat double precision,
	p_center_lng double precision,
	p_qasa_area text,
	p_landlords text[],
	p_town_id integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_id uuid;
begin
	perform private.require_admin();

	if not exists (select 1 from public.household where id = p_household) then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	insert into public.search_area (household_id, name, center_lat, center_lng, qasa_area, landlords, town_id)
	values (
		p_household, btrim(coalesce(p_name, '')), p_center_lat, p_center_lng, p_qasa_area,
		coalesce(p_landlords, '{}'), p_town_id
	)
	returning id into v_id;
	perform private.log_admin_action('add_search_area', v_id::text, jsonb_build_object('household_id', p_household));
	return v_id;
end;
$$;
revoke all on function public.admin_add_search_area(uuid, text, double precision, double precision, text, text[], integer) from public, anon;
grant execute on function public.admin_add_search_area(uuid, text, double precision, double precision, text, text[], integer) to authenticated;

drop function public.admin_update_search_area(uuid, text, double precision, double precision, text, text[]);
create function public.admin_update_search_area(
	p_area uuid,
	p_name text,
	p_center_lat double precision,
	p_center_lng double precision,
	p_qasa_area text,
	p_landlords text[],
	p_town_id integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_name text := btrim(coalesce(p_name, ''));
	v_household uuid;
begin
	perform private.require_admin();

	update public.search_area a
	set name = v_name,
		center_lat = p_center_lat,
		center_lng = p_center_lng,
		qasa_area = p_qasa_area,
		landlords = coalesce(p_landlords, '{}'),
		-- The town picked in the form. Without one, keep the town while the name
		-- stays, and link a renamed area to the largest town of its new name.
		town_id = case
			when p_town_id is not null then p_town_id
			when a.name = v_name then a.town_id
			else (
				select t.id from public.town t
				where lower(t.name) = lower(v_name)
				order by t.population desc
				limit 1
			)
		end
	where a.id = p_area
	returning a.household_id into v_household;

	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	perform private.log_admin_action('update_search_area', p_area::text, jsonb_build_object('household_id', v_household));
end;
$$;
revoke all on function public.admin_update_search_area(uuid, text, double precision, double precision, text, text[], integer) from public, anon;
grant execute on function public.admin_update_search_area(uuid, text, double precision, double precision, text, text[], integer) to authenticated;
