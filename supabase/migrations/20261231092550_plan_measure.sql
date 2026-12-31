-- Measurements taken at a viewing (issue #346, spec 7.15, 7.21): the width and length of the
-- rooms, and how high the ceiling is. They correct the floor plan's scale and rooms where it is
-- shown, and are kept apart from both, so that a wrong number can be taken back.
--
-- Safe to apply while the current app runs: a new table, a new column that a trigger fills, and
-- public.export_my_data() and private.model_payload() also return it.

create table public.plan_measure (
	listing_id uuid not null references public.listing (id) on delete cascade,
	-- The plan's address in the ad; empty for the whole home and for a room that is on no plan.
	plan_url text not null default '' check (char_length(plan_url) <= 1000),
	-- The room's name, numbered when several share it; empty for the whole home.
	room text not null default ''
		check (room = btrim(room) and char_length(room) <= 48 and not private.has_personnummer(room)),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- A point in the room, as shares of the drawing, to find it by under another name.
	x numeric(5, 4) check (x between 0 and 1),
	y numeric(5, 4) check (y between 0 and 1),
	width_cm smallint check (width_cm between 30 and 3000),
	length_cm smallint check (length_cm between 30 and 3000),
	height_cm smallint check (height_cm between 150 and 600),
	-- A member has said that the side is right although the drawing says something else.
	width_ok boolean not null default false,
	length_ok boolean not null default false,
	-- Who changed it last, set by the trigger.
	updated_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	primary key (listing_id, plan_url, room),
	check ((x is null) = (y is null)),
	check (case when room = ''
		then plan_url = '' and x is null and width_cm is null and length_cm is null
		else height_cm is null end)
);

comment on table public.plan_measure is
	'What the household has measured in a home; it corrects the floor plan (spec 7.15, 7.21).';

create index plan_measure_household_id_idx on public.plan_measure (household_id);
create index plan_measure_updated_by_idx on public.plan_measure (updated_by);

-- Who measured, for the other member to see: only when a length changes, not a yes to one.
create function private.stamp_plan_measure()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	-- Without a signed-in member it is the account's deletion clearing updated_by.
	if (select auth.uid()) is not null and (
		tg_op = 'INSERT'
		or (new.width_cm, new.length_cm, new.height_cm)
			is distinct from (old.width_cm, old.length_cm, old.height_cm)
	) then
		new.updated_by := (select auth.uid());
	elsif tg_op = 'UPDATE' then
		-- After plan_measure_check, which sets it to now.
		new.updated_at := old.updated_at;
	end if;
	return new;
end;
$$;

revoke all on function private.stamp_plan_measure() from public;

create trigger plan_measure_check
	before insert or update on public.plan_measure
	for each row execute function private.check_plan_row();

create trigger plan_measure_stamp
	before insert or update on public.plan_measure
	for each row execute function private.stamp_plan_measure();

-- A door is measured at the viewing too, so the other member is told who did it.
alter table public.plan_door
	add column updated_by uuid default auth.uid() references public.profile (id) on delete set null;

create index plan_door_updated_by_idx on public.plan_door (updated_by);

-- Only when the width changes, not when a door is said to be the front one.
create function private.stamp_plan_door()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if (select auth.uid()) is not null
		and (tg_op = 'INSERT' or new.width_cm is distinct from old.width_cm) then
		new.updated_by := (select auth.uid());
	elsif tg_op = 'UPDATE' then
		-- After plan_door_check, which sets it to now.
		new.updated_at := old.updated_at;
	end if;
	return new;
end;
$$;

revoke all on function private.stamp_plan_door() from public;

create trigger plan_door_stamp
	before insert or update on public.plan_door
	for each row execute function private.stamp_plan_door();

alter table public.plan_measure enable row level security;

revoke all on public.plan_measure from anon, authenticated;
grant select, delete on public.plan_measure to authenticated;
-- An upsert names its key columns in the update too, so they are granted.
grant insert (listing_id, plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok),
	update (listing_id, plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok)
	on public.plan_measure to authenticated;

create policy "Members can read their household's measurements"
	on public.plan_measure for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add measurements to their household"
	on public.plan_measure for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can change their household's measurements"
	on public.plan_measure for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's measurements"
	on public.plan_measure for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- The home shared in 3D (spec 7.21)
-- ---------------------------------------------------------------------------

-- Same as before (20261231085307_furniture_way_in.sql), plus "measures": the link
-- shows the home as the app does. What is measured can stand in for the scale.
create or replace function private.model_payload(p_household_id uuid, p_listing_id uuid, p_plan_url text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'scale', case when s.plan_url is not null then jsonb_build_object(
			'ax', s.ax, 'ay', s.ay, 'bx', s.bx, 'by', s."by", 'length_cm', s.length_cm
		) end,
		-- What was measured in the plan's rooms, and the ceiling, but not who measured.
		-- A room on no plan is left out: the page does not show it.
		'measures', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'room', e.room, 'x', e.x, 'y', e.y,
				'width_cm', e.width_cm, 'length_cm', e.length_cm, 'height_cm', e.height_cm,
				'width_ok', e.width_ok, 'length_ok', e.length_ok
			) order by e.created_at, e.room), '[]')
			from public.plan_measure e
			where e.listing_id = p_listing_id and e.household_id = p_household_id
				and (e.plan_url = p_plan_url or (e.plan_url = '' and e.room = ''))
		),
		-- The rooms as a member corrected them count before the AI's.
		'rooms', private.only_keys(
			coalesce(ro.rooms, r.reading -> 'rooms'), array['name', 'x1', 'y1', 'x2', 'y2']
		),
		-- With the width of each door that the household has measured.
		'doors', (
			select coalesce(jsonb_agg(
				e.door || case when w.width_cm is null then '{}' else jsonb_build_object('width_cm', w.width_cm) end
				order by e.at
			), '[]')
			from jsonb_array_elements(private.only_keys(r.reading -> 'doors', array['x', 'y']))
				with ordinality as e(door, at)
			left join public.plan_door w
				on w.listing_id = p_listing_id and w.plan_url = p_plan_url
				and w.household_id = p_household_id
				and w.x = round((e.door ->> 'x')::numeric, 4) and w.y = round((e.door ->> 'y')::numeric, 4)
		),
		'wardrobes', private.only_keys(
			r.reading -> 'wardrobes', array['name', 'x1', 'y1', 'x2', 'y2']
		),
		'windows', private.only_keys(r.reading -> 'windows', array['x1', 'y1', 'x2', 'y2']),
		'furniture', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'name', f.name, 'width_cm', f.width_cm, 'depth_cm', f.depth_cm,
				'x', p.x, 'y', p.y, 'turn', p.turn
			) || case when f.height_cm is null then '{}' else jsonb_build_object('height_cm', f.height_cm) end
			order by f.created_at, f.name, f.id), '[]')
			from public.furniture_place p
			join public.furniture f on f.id = p.furniture_id
			where p.listing_id = p_listing_id and p.plan_url = p_plan_url
				and p.household_id = p_household_id
		),
		-- What the household has corrected, and what AI read, which counts elsewhere.
		'materials', (
			select jsonb_build_object(
				'rooms', private.only_keys(m.materials -> 'rooms', array['x', 'y', 'floor', 'wall']),
				'kitchen', m.materials -> 'kitchen'
			)
			from public.plan_materials m
			where m.listing_id = p_listing_id and m.plan_url = p_plan_url
				and m.household_id = p_household_id
		),
		'materials_read', (
			select jsonb_build_object(
				'rooms', private.only_keys(m.materials -> 'rooms', array['x', 'y', 'floor', 'wall']),
				'kitchen', m.materials -> 'kitchen'
			)
			from public.plan_materials_reading m
			where m.listing_id = p_listing_id and m.plan_url = p_plan_url
				and m.household_id = p_household_id and m.materials is not null
		)
	)
	from public.listing l
	left join public.plan_scale s
		on s.listing_id = l.id and s.plan_url = p_plan_url and s.household_id = l.household_id
	left join public.plan_reading r
		on r.listing_id = l.id and r.plan_url = p_plan_url and r.household_id = l.household_id
	left join public.plan_rooms ro
		on ro.listing_id = l.id and ro.plan_url = p_plan_url and ro.household_id = l.household_id
	where l.id = p_listing_id and l.household_id = p_household_id
		and (s.plan_url is not null or exists (
			select 1 from public.plan_measure e
			where e.listing_id = l.id and e.household_id = l.household_id
				and e.plan_url = p_plan_url and e.room <> ''
		));
$$;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261231085307_furniture_way_in.sql), plus "plan_measure"
-- under each listing and who measured a door.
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
	v_queues jsonb := '[]';
	v_checks jsonb := '[]';
	v_furniture jsonb := '[]';
	v_listings jsonb := '[]';
	v_move_plans jsonb := '[]';
	v_templates jsonb := '[]';
	v_share_links jsonb := '[]';
	v_shortlists jsonb := '[]';
	v_model_links jsonb := '[]';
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

		-- The household's housing queues, the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(q), v_user_id, array['household_id'], array['user_id'])
				order by q.created_at, q.id
			), '[]')
		into v_queues
		from public.housing_queue q
		where q.household_id = v_household_id;

		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(f), v_user_id, array['household_id']) order by f.created_at, f.id
			), '[]')
		into v_furniture
		from public.furniture f
		where f.household_id = v_household_id;

		-- The household's checklist (spec 7.5), the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(c), v_user_id, array['household_id'], array['user_id', 'updated_by']
				) order by c.user_id = v_user_id desc, c.item
			), '[]')
		into v_checks
		from public.application_check c
		where c.household_id = v_household_id;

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
					'listing_change', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(lc), v_user_id, array['household_id', 'listing_id']
								) order by lc.changed_at, lc.id
							), '[]')
						from public.listing_change lc
						where lc.listing_id = l.id and lc.household_id = v_household_id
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
					),
					'listing_rating', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(r), v_user_id,
									array['household_id', 'listing_id'], array['user_id']
								) order by r.user_id = v_user_id desc, r.updated_at
							), '[]')
						from public.listing_rating r
						where r.listing_id = l.id and r.household_id = v_household_id
							and (
								r.user_id = v_user_id
								or exists (
									select 1 from public.listing_rating mine
									where mine.listing_id = l.id and mine.user_id = v_user_id
								)
							)
					),
					'scam_flag', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sf), v_user_id,
									array['household_id', 'listing_id'], array['created_by']
								) order by sf.created_at, sf.id
							), '[]')
						from public.scam_flag sf
						where sf.listing_id = l.id and sf.household_id = v_household_id
					),
					'signing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(sc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by sc.created_at, sc.step
							), '[]')
						from public.signing_check sc
						where sc.listing_id = l.id and sc.household_id = v_household_id
					),
					'viewing_check', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vc), v_user_id,
									array['household_id', 'listing_id'], array['updated_by']
								) order by vc.created_at, vc.item
							), '[]')
						from public.viewing_check vc
						where vc.listing_id = l.id and vc.household_id = v_household_id
					),
					'plan_scale', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(ps), v_user_id, array['household_id', 'listing_id']
								) order by ps.plan_url
							), '[]')
						from public.plan_scale ps
						where ps.listing_id = l.id and ps.household_id = v_household_id
					),
					'furniture_place', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(fp), v_user_id, array['household_id', 'listing_id']
								) order by fp.plan_url, fp.furniture_id
							), '[]')
						from public.furniture_place fp
						where fp.listing_id = l.id and fp.household_id = v_household_id
					),
					'plan_rooms', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pr), v_user_id, array['household_id', 'listing_id']
								) order by pr.plan_url
							), '[]')
						from public.plan_rooms pr
						where pr.listing_id = l.id and pr.household_id = v_household_id
					),
					'plan_cleared', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pc), v_user_id, array['household_id', 'listing_id']
								) order by pc.plan_url
							), '[]')
						from public.plan_cleared pc
						where pc.listing_id = l.id and pc.household_id = v_household_id
					),
					'plan_materials', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pm), v_user_id, array['household_id', 'listing_id']
								) order by pm.plan_url
							), '[]')
						from public.plan_materials pm
						where pm.listing_id = l.id and pm.household_id = v_household_id
					),
					'plan_door', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pd), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pd.plan_url, pd.x, pd.y
							), '[]')
						from public.plan_door pd
						where pd.listing_id = l.id and pd.household_id = v_household_id
					),
					'plan_measure', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pe), v_user_id, array['household_id', 'listing_id'], array['updated_by']
								) order by pe.created_at, pe.plan_url, pe.room
							), '[]')
						from public.plan_measure pe
						where pe.listing_id = l.id and pe.household_id = v_household_id
					),
					-- When and by whom; the picture itself is on the listing's page.
					'viewing_photo', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(vp), v_user_id,
									array['household_id', 'listing_id', 'path', 'small_path'],
									array['uploaded_by']
								) order by vp.created_at, vp.id
							), '[]')
						from public.viewing_photo vp
						where vp.listing_id = l.id and vp.household_id = v_household_id
							and vp.uploaded_at is not null
					),
					-- The inspection on moving in; the pictures are on its page.
					'move_in_inspection', (
						select private.export_row(
								to_jsonb(mi), v_user_id,
								array['household_id', 'listing_id'], array['created_by', 'updated_by']
							)
							|| jsonb_build_object(
								'inspection_room', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ir), v_user_id,
												array['household_id', 'listing_id'], array['updated_by']
											) order by ir.position, ir.created_at, ir.id
										), '[]')
									from public.inspection_room ir
									where ir.listing_id = l.id and ir.household_id = v_household_id
								),
								'inspection_fault', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(f), v_user_id,
												array['household_id', 'listing_id'], array['created_by']
											) order by f.found_on, f.created_at, f.id
										), '[]')
									from public.inspection_fault f
									where f.listing_id = l.id and f.household_id = v_household_id
								),
								'inspection_photo', (
									select coalesce(jsonb_agg(
											private.export_row(
												to_jsonb(ip), v_user_id,
												array['household_id', 'listing_id', 'path', 'small_path'],
												array['uploaded_by']
											) order by ip.taken_at, ip.id
										), '[]')
									from public.inspection_photo ip
									where ip.listing_id = l.id and ip.household_id = v_household_id
										and ip.uploaded_at is not null
								)
							)
						from public.move_in_inspection mi
						where mi.listing_id = l.id and mi.household_id = v_household_id
					)
				)
				order by l.first_seen_at, l.id
			), '[]')
		into v_listings
		from public.listing l
		where l.household_id = v_household_id;

		-- The household's moving plans with their tasks (spec 7.19).
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(mp), v_user_id, array['household_id'], array['created_by'])
				|| jsonb_build_object(
					'move_task', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mt), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'home_of']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					)
				) order by mp.created_at, mp.id
			), '[]')
		into v_move_plans
		from public.move_plan mp
		where mp.household_id = v_household_id;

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

		-- Shortlists without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(s), v_user_id, array['household_id', 'token'], array['created_by']
				) || jsonb_build_object(
					'listing_ids', (
						select coalesce(jsonb_agg(sl.listing_id order by sl.position), '[]')
						from public.shortlist_listing sl
						where sl.shortlist_id = s.id and sl.household_id = v_household_id
					),
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.shortlist_view v
						where v.shortlist_id = s.id and v.household_id = v_household_id
					)
				) order by s.created_at, s.id
			), '[]')
		into v_shortlists
		from public.shortlist s
		where s.household_id = v_household_id;

		-- Links to a home in 3D without their token, and views as timestamps only.
		select coalesce(jsonb_agg(
				private.export_row(
					to_jsonb(k), v_user_id, array['household_id', 'token', 'ratio'], array['created_by']
				) || jsonb_build_object(
					'views', (
						select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
						from public.model_link_view v
						where v.model_link_id = k.id and v.household_id = v_household_id
					)
				) order by k.created_at, k.id
			), '[]')
		into v_model_links
		from public.model_link k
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
			'phone', v_profile.phone,
			'share_email', v_profile.share_email,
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
		-- The member's own photo for landlords, as base64.
		'member_photo', (
			select private.export_row(to_jsonb(mp), v_user_id, array['user_id', 'household_id'])
			from public.member_photo mp
			where mp.user_id = v_user_id and not mp.of_both
		),
		-- The household's photo of both members, whoever added it: it shows the user.
		'photo_of_both', (
			select private.export_row(to_jsonb(mp), v_user_id, array['household_id', 'of_both'], array['user_id'])
			from public.member_photo mp
			where mp.household_id = v_household_id and mp.of_both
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
		'listing_change_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.change_id
				), '[]')
			from public.listing_change_notice n
			where n.user_id = v_user_id
		),
		'queue_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.queue_reminder r
			where r.user_id = v_user_id
		),
		'move_reminder', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(r), v_user_id, array['user_id']) order by r.created_at, r.id
				), '[]')
			from public.move_reminder r
			where r.user_id = v_user_id
		),
		'digest', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(d), v_user_id, array['user_id']) order by d.created_at, d.id
				), '[]')
			from public.digest d
			where d.user_id = v_user_id
		),
		'vacancy_page_notice', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.vacancy_page_notice n
			where n.user_id = v_user_id
		),
		'notification', (
			select coalesce(jsonb_agg(
					private.export_row(to_jsonb(n), v_user_id, array['user_id']) order by n.created_at, n.id
				), '[]')
			from public.notification n
			where n.user_id = v_user_id
		),
		'app_admin', exists (select 1 from public.app_admin a where a.user_id = v_user_id),
		'admin_action', (
			select coalesce(jsonb_agg(
					jsonb_build_object('action', l.action, 'created_at', l.created_at)
					order by l.created_at, l.id
				), '[]')
			from public.admin_action l
			where l.admin_id = v_user_id
		),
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
		'housing_queue', v_queues,
		'application_check', v_checks,
		'furniture', v_furniture,
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links,
		'shortlist', v_shortlists,
		'model_link', v_model_links
	);
end;
$$;
