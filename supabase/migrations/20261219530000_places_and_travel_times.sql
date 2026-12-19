-- Places and travel times (spec 7.8, issue #50).
--
-- A household's places are the ones its members add (work, school, family)
-- and the default places of each search area (grocery stores, health centre,
-- the town centre, the bus station), found in OpenStreetMap by the server.
-- Default places belong to the household's area, so a member can hide one
-- without affecting another household. Travel times from each listing to each
-- visible place, walking, cycling and driving, are computed once by the
-- server (OpenRouteService) and kept in commute_time.
--
-- Safe to apply while the current app runs: two new tables, one new column on
-- search_area that only the server writes, new triggers that only clear
-- cached data, and export_my_data() gains a "place" key. Nothing the current
-- app reads or writes changes.

-- ---------------------------------------------------------------------------
-- Places
-- ---------------------------------------------------------------------------

create table public.place (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- Set for a default place: the search area it was found for.
	search_area_id uuid references public.search_area (id) on delete cascade,
	name text not null check (char_length(btrim(name)) between 1 and 100),
	-- Own places: work, school, family, other. Default places: grocery,
	-- health (health centre or hospital), centre (the area's center), bus.
	category text not null check (
		category in ('work', 'school', 'family', 'other', 'grocery', 'health', 'centre', 'bus')
	),
	lat double precision not null check (lat between -90 and 90),
	lng double precision not null check (lng between -180 and 180),
	-- The address as the geocoder found it, shown so a member can check it.
	address text check (address is null or char_length(address) <= 300),
	is_default boolean not null default false,
	-- A default place's OpenStreetMap object (e.g. "node/123"), or "center".
	osm_id text check (osm_id is null or char_length(osm_id) <= 40),
	-- A member hid it; hidden places get no travel times and are not shown.
	hidden boolean not null default false,
	created_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	constraint place_default_has_area check (
		is_default = (search_area_id is not null) and is_default = (osm_id is not null)
	),
	constraint place_own_category check (
		is_default or category in ('work', 'school', 'family', 'other')
	)
);

comment on table public.place is
	'Places travel times are measured to (spec 7.8): own places and each search area''s default places.';

create index place_household_id_idx on public.place (household_id);
create unique index place_area_osm_idx on public.place (search_area_id, osm_id);
create index place_created_by_idx on public.place (created_by);

-- At most twenty own places per household, which keeps the travel times modest.
create function private.check_place_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not new.is_default and (
		select count(*) from public.place
		where household_id = new.household_id and not is_default
	) >= 20 then
		raise exception 'too_many_places' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_place_limit() from public;

create trigger place_limit
	before insert on public.place
	for each row execute function private.check_place_limit();

-- Members can only hide or show a default place; the server keeps the rest.
create function private.check_default_place_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if old.is_default
		and (select current_role) = 'authenticated'
		and (new.name, new.category, new.lat, new.lng, new.address)
			is distinct from (old.name, old.category, old.lat, old.lng, old.address)
	then
		raise exception 'default_place_locked' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_default_place_update() from public;

create trigger place_default_locked
	before update on public.place
	for each row execute function private.check_default_place_update();

-- When the server last looked up this area's default places; cleared when
-- the center moves, so they are looked up again.
alter table public.search_area add column places_fetched_at timestamptz;

create function private.clear_area_places_fetched()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if (new.center_lat, new.center_lng) is distinct from (old.center_lat, old.center_lng) then
		new.places_fetched_at := null;
	end if;
	return new;
end;
$$;

revoke all on function private.clear_area_places_fetched() from public;

create trigger search_area_places_moved
	before update on public.search_area
	for each row execute function private.clear_area_places_fetched();

-- ---------------------------------------------------------------------------
-- Travel times
-- ---------------------------------------------------------------------------

create table public.commute_time (
	listing_id uuid not null references public.listing (id) on delete cascade,
	place_id uuid not null references public.place (id) on delete cascade,
	mode text not null check (mode in ('walking', 'cycling', 'driving')),
	-- Null when there is no route (for example across water).
	minutes numeric(6, 1) check (minutes is null or minutes >= 0),
	distance_m integer check (distance_m is null or distance_m >= 0),
	computed_at timestamptz not null default now(),
	primary key (listing_id, place_id, mode)
);

comment on table public.commute_time is
	'Travel time from a listing to a place by one mode, computed once by the server (spec 7.8).';

create index commute_time_place_id_idx on public.commute_time (place_id);

-- A listing or place that moves loses its travel times, so they are computed again.
create function private.clear_listing_commute_times()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (new.lat, new.lng) is distinct from (old.lat, old.lng) then
		delete from public.commute_time where listing_id = new.id;
	end if;
	return null;
end;
$$;

revoke all on function private.clear_listing_commute_times() from public;

create trigger listing_commute_times_moved
	after update of lat, lng on public.listing
	for each row execute function private.clear_listing_commute_times();

create function private.clear_place_commute_times()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (new.lat, new.lng) is distinct from (old.lat, old.lng) then
		delete from public.commute_time where place_id = new.id;
	end if;
	return null;
end;
$$;

revoke all on function private.clear_place_commute_times() from public;

create trigger place_commute_times_moved
	after update of lat, lng on public.place
	for each row execute function private.clear_place_commute_times();

-- Listings that lack a travel time by some mode to some visible place of
-- their household, newest first: what the server computes next. Removed
-- listings are left out unless asked for by id (its own page).
create function public.pending_commute_times(
	p_household uuid default null,
	p_listing uuid default null,
	p_limit integer default 1000
)
returns table (listing_id uuid, household_id uuid, lat double precision, lng double precision, mode text)
language sql
stable
security definer
set search_path = ''
as $$
	select l.id, l.household_id, l.lat, l.lng, m.mode
	from public.listing l
	cross join (values ('walking'), ('cycling'), ('driving')) as m (mode)
	where l.lat is not null and l.lng is not null
		and (p_listing is not null or l.removed_at is null)
		and (p_household is null or l.household_id = p_household)
		and (p_listing is null or l.id = p_listing)
		and exists (
			select 1 from public.place p
			where p.household_id = l.household_id and not p.hidden
				and not exists (
					select 1 from public.commute_time c
					where c.listing_id = l.id and c.place_id = p.id and c.mode = m.mode
				)
		)
	order by l.first_seen_at desc, l.id, m.mode
	limit least(greatest(coalesce(p_limit, 1000), 1), 5000);
$$;

revoke all on function public.pending_commute_times(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.pending_commute_times(uuid, uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.place enable row level security;
alter table public.commute_time enable row level security;

revoke all on public.place, public.commute_time from anon, authenticated;

grant select on public.place to authenticated;
grant insert (name, category, lat, lng, address) on public.place to authenticated;
grant update (name, category, lat, lng, address, hidden) on public.place to authenticated;
grant delete on public.place to authenticated;

create policy "Members can read their household's places"
	on public.place for select to authenticated
	using (household_id = (select private.current_household_id()));

-- is_default cannot be set by members (no column grant), so it stays false.
create policy "Members can add places"
	on public.place for insert to authenticated
	with check (household_id = (select private.current_household_id()) and not is_default);

create policy "Members can edit their household's places"
	on public.place for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

-- Default places are hidden, not removed; the server would find them again.
create policy "Members can remove their household's own places"
	on public.place for delete to authenticated
	using (household_id = (select private.current_household_id()) and not is_default);

grant select on public.commute_time to authenticated;

create policy "Members can read travel times to their household's places"
	on public.commute_time for select to authenticated
	using (
		place_id in (
			select id from public.place
			where household_id = (select private.current_household_id())
		)
	);

-- The server looks up default places and computes travel times.
grant select, insert, update, delete on public.place, public.commute_time to service_role;
grant update (places_fetched_at) on public.search_area to service_role;

-- ---------------------------------------------------------------------------
-- Download my data: the household's own places
-- ---------------------------------------------------------------------------

-- Same as before (20261219500000_export_my_data.sql), plus "place".
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_user_id uuid := (select auth.uid());
	v_household_id uuid;
	v_profile public.profile;
	v_household jsonb := null;
	v_search_areas jsonb := '[]';
	v_places jsonb := '[]';
	v_listings jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
begin
	if v_user_id is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;

	select * into v_profile from public.profile where id = v_user_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	v_household_id := v_profile.household_id;

	-- The household's shared data. Everything here is filtered by the user's
	-- own household, because a security definer function bypasses RLS.
	if v_household_id is not null then
		select private.export_row(
				to_jsonb(h), v_user_id,
				array['areas_changed_at', 'areas_fetched_at'], array['created_by']
			)
		into v_household
		from public.household h
		where h.id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(a), v_user_id, array['household_id']) order by a.created_at, a.id
			), '[]')
		into v_search_areas
		from public.search_area a
		where a.household_id = v_household_id;

		-- The household's own places (work, school, family). Default places
		-- come from OpenStreetMap and are left out.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(p), v_user_id,
					array['household_id', 'search_area_id', 'osm_id', 'is_default'], array['created_by']
				) order by p.created_at, p.id
			), '[]')
		into v_places
		from public.place p
		where p.household_id = v_household_id and not p.is_default;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(l), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'listing_source', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(s), v_user_id,
									array['household_id', 'listing_id', 'raw_payload']
								) order by s.created_at, s.id
							), '[]')
						from public.listing_source s
						where s.listing_id = l.id and s.household_id = v_household_id
					),
					'listing_image', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(i), v_user_id, array['household_id', 'listing_id']
								) order by i.position, i.id
							), '[]')
						from public.listing_image i
						where i.listing_id = l.id and i.household_id = v_household_id
					),
					'listing_status', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(st), v_user_id,
									array['household_id', 'listing_id'], array['changed_by']
								) order by st.changed_at, st.id
							), '[]')
						from public.listing_status st
						where st.listing_id = l.id and st.household_id = v_household_id
					),
					'listing_note', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(n), v_user_id,
									array['household_id', 'listing_id'], array['author_id']
								) order by n.created_at, n.id
							), '[]')
						from public.listing_note n
						where n.listing_id = l.id and n.household_id = v_household_id
					),
					'listing_hidden', (
						select private.export_row(
								to_jsonb(hd), v_user_id,
								array['household_id', 'listing_id'], array['hidden_by']
							)
						from public.listing_hidden hd
						where hd.listing_id = l.id and hd.household_id = v_household_id
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(t), v_user_id, array['household_id'], array['created_by']
				) order by t.created_at, t.id
			), '[]')
		into v_templates
		from public.message_template t
		where t.household_id = v_household_id;

		-- Share links without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				jsonb_build_object(
					'id', k.id,
					'label', k.label,
					'fields', k.fields,
					'rent_sek', k.rent_sek,
					'language', k.language,
					'created_by', private.export_author(k.created_by, v_user_id),
					'created_at', k.created_at,
					'expires_at', k.expires_at,
					'revoked_at', k.revoked_at,
					'view_count', (
						select count(*) from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.share_link_view v
						where v.share_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_share_links
		from public.share_link k
		where k.household_id = v_household_id;
	end if;

	return jsonb_build_object(
		'exported_at', now(),
		'format_version', 1,

		-- About the user.
		'profile', jsonb_build_object(
			'id', v_profile.id,
			'email', v_profile.email,
			'display_name', v_profile.display_name,
			'language', v_profile.language,
			'created_at', v_profile.created_at,
			'household_id', v_profile.household_id,
			'household_name', (select h.name from public.household h where h.id = v_household_id)
		),
		'user_preferences', (
			select private.export_row(to_jsonb(p), v_user_id, array['user_id'])
			from public.user_preferences p
			where p.user_id = v_user_id
		),
		'finance_profile', (
			select private.export_row(
					to_jsonb(f), v_user_id, array['user_id', 'household_id'], array['updated_by']
				)
			from public.finance_profile f
			where f.user_id = v_user_id
		),
		-- One entry per device. The endpoint and keys are credentials for
		-- sending to the device and are left out.
		'push_subscription', (
			select coalesce(jsonb_agg(
					jsonb_build_object('id', ps.id, 'created_at', ps.created_at)
					order by ps.created_at, ps.id
				), '[]')
			from public.push_subscription ps
			where ps.user_id = v_user_id
		),
		'alert', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(a), v_user_id, array['user_id']) order by a.created_at, a.id
				), '[]')
			from public.alert a
			where a.user_id = v_user_id
		),
		'reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.reminder r
			where r.user_id = v_user_id
		),
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
		'landlord_suggestion', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(s), v_user_id, array['household_id', 'suggested_by']
					) order by s.created_at, s.id
				), '[]')
			from public.landlord_suggestion s
			where s.suggested_by = v_user_id
		),
		-- Only invitations the user sent, with the address they typed.
		'household_invitation', (
			select coalesce(jsonb_agg(
					private.export_row(
						to_jsonb(i), v_user_id, array['household_id', 'invited_by']
					) order by i.created_at, i.id
				), '[]')
			from public.household_invitation i
			where i.invited_by = v_user_id
		),

		-- The household's shared data (empty without a household).
		'household', v_household,
		'search_area', v_search_areas,
		'place', v_places,
		'listing', v_listings,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
