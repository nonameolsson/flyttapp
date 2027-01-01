-- A link for those who help with the move (issue #356, spec 7.19): someone
-- without an account sees which room each moving box goes to. Its token, expiry
-- and revoking follow model_link (spec 7.21), in tables of its own.
--
-- Safe to apply while the current app runs: new tables and functions, and a
-- replaced public.export_my_data() with the same signature.

create table public.helper_link (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null,
	plan_id uuid not null,
	-- 64 hex characters from two random UUIDs: 244 random bits.
	token text not null unique
		default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
	-- Who it is for, so that the members can tell their links apart. Never on the page.
	label text check (char_length(label) between 1 and 100),
	language text not null default 'sv' check (language in ('sv', 'en')),
	created_by uuid default auth.uid() references auth.users (id) on delete set null,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	revoked_at timestamptz,
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.helper_link is
	'A link that shows helpers which room each moving box goes to, until it expires or is revoked (spec 7.19).';

create index helper_link_plan_id_idx on public.helper_link (plan_id, household_id);
create index helper_link_household_id_idx on public.helper_link (household_id);
create index helper_link_created_by_idx on public.helper_link (created_by);

create table public.helper_link_view (
	id bigint generated always as identity primary key,
	helper_link_id uuid not null references public.helper_link (id) on delete cascade,
	household_id uuid not null references public.household (id) on delete cascade,
	viewed_at timestamptz not null default now()
);

comment on table public.helper_link_view is
	'Each time a helpers'' page was opened by someone outside the household (spec 10). Time only.';

create index helper_link_view_link_idx on public.helper_link_view (helper_link_id, viewed_at desc);
create index helper_link_view_household_idx on public.helper_link_view (household_id);

-- ---------------------------------------------------------------------------
-- What a link shows
-- ---------------------------------------------------------------------------

-- Where the boxes and the furniture go, as it is now. Every field is named
-- here, so a page cannot show more: never what is in a box, a photo, the
-- address, a member's name, a note, a date, a tick or the landlord's drawing.
create function private.helper_payload(p_plan_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'boxes', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'number', b.number, 'room', btrim(b.room), 'fragile', b.fragile, 'heavy', b.heavy
			) order by b.number), '[]')
			from public.moving_box b
			where b.plan_id = mp.id and b.household_id = mp.household_id
		),
		-- The letter and tape of the rooms that boxes go to now.
		'rooms', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'name', r.name, 'letter', r.letter, 'tape', r.tape
			) order by r.letter), '[]')
			from public.moving_room r
			where r.plan_id = mp.id and r.household_id = mp.household_id
				and exists (
					select 1 from public.moving_box b
					where b.plan_id = mp.id and lower(btrim(b.room)) = lower(btrim(r.name))
				)
		),
		-- The rooms and the furniture on each floor plan the ad still has, without its address.
		'plans', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'ratio', s.ratio,
				-- The rooms as a member corrected them count before the AI's.
				'rooms', private.only_keys(
					coalesce(ro.rooms, pr.reading -> 'rooms'), array['name', 'x1', 'y1', 'x2', 'y2']
				),
				'furniture', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'name', f.name, 'x', fp.x, 'y', fp.y
					) order by f.created_at, f.name, f.id), '[]')
					from public.furniture_place fp
					join public.furniture f on f.id = fp.furniture_id and f.coming
					where fp.listing_id = mp.listing_id and fp.plan_url = plan.url
						and fp.household_id = mp.household_id
				)
			) order by plan.url), '[]')
			from (
				select distinct url.value #>> '{}' as url
				from public.listing_source ls
				cross join lateral jsonb_array_elements(
					case when jsonb_typeof(ls.raw_payload -> 'floorPlans') = 'array'
						then ls.raw_payload -> 'floorPlans' else '[]'::jsonb end
				) url
				where ls.listing_id = mp.listing_id and ls.household_id = mp.household_id
			) plan
			left join public.plan_rooms ro
				on ro.listing_id = mp.listing_id and ro.plan_url = plan.url
					and ro.household_id = mp.household_id
			left join public.plan_reading pr
				on pr.listing_id = mp.listing_id and pr.plan_url = plan.url
					and pr.household_id = mp.household_id
			left join public.plan_scale s
				on s.listing_id = mp.listing_id and s.plan_url = plan.url
					and s.household_id = mp.household_id
			where jsonb_array_length(private.only_keys(
				coalesce(ro.rooms, pr.reading -> 'rooms'), array['name']
			)) > 0
		)
	)
	from public.move_plan mp
	where mp.id = p_plan_id;
$$;

revoke all on function private.helper_payload(uuid) from public;

-- What a link would show, for the member who is about to make one. Null for a
-- home that is not the household's or has no moving plan.
create function public.preview_helper_page(p_listing_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select private.helper_payload(mp.id)
	from public.move_plan mp
	where mp.listing_id = p_listing_id
		and mp.household_id = private.current_household_id();
$$;

revoke all on function public.preview_helper_page(uuid) from public, anon;
grant execute on function public.preview_helper_page(uuid) to authenticated;

-- Makes a link that works through the day p_until, at most 30 days ahead.
create function public.create_helper_link(
	p_listing_id uuid, p_until date, p_language text, p_label text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_plan_id uuid;
	v_id uuid;
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if v_household_id is null then
		raise exception 'no_household' using errcode = 'P0001';
	end if;
	if p_until is null or p_until < v_today or p_until > v_today + 30
		or p_language is null or p_language not in ('sv', 'en')
		or char_length(btrim(p_label)) > 100
	then
		raise exception 'invalid_helper_link' using errcode = 'P0001';
	end if;
	select mp.id into v_plan_id
	from public.move_plan mp
	where mp.listing_id = p_listing_id and mp.household_id = v_household_id;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;

	insert into public.helper_link (household_id, plan_id, label, language, expires_at)
	values (
		v_household_id, v_plan_id, nullif(btrim(p_label), ''), p_language,
		(p_until + time '23:59:59') at time zone 'Europe/Stockholm'
	)
	returning id into v_id;
	return v_id;
end;
$$;

revoke all on function public.create_helper_link(uuid, date, text, text) from public, anon;
grant execute on function public.create_helper_link(uuid, date, text, text) to authenticated;

-- Lets a link that still works do so through a later day, at most 30 days
-- ahead, as when the move has been put off.
create function public.extend_helper_link(p_link_id uuid, p_until date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_today date := (now() at time zone 'Europe/Stockholm')::date;
	v_expires_at timestamptz := (p_until + time '23:59:59') at time zone 'Europe/Stockholm';
begin
	if (select auth.uid()) is null then
		raise exception 'not_authenticated' using errcode = '28000';
	end if;
	if p_until is null or p_until < v_today or p_until > v_today + 30 then
		raise exception 'invalid_helper_link' using errcode = 'P0001';
	end if;
	-- A link that works longer already, as when both members extend it, keeps its day.
	update public.helper_link
	set expires_at = greatest(expires_at, v_expires_at)
	where id = p_link_id and household_id = private.current_household_id()
		and revoked_at is null and expires_at > now();
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
end;
$$;

revoke all on function public.extend_helper_link(uuid, date) from public, anon;
grant execute on function public.extend_helper_link(uuid, date) to authenticated;

-- What the link shows, for anyone holding the token: private.helper_payload()
-- and the page's language. Null when the token is unknown, expired or revoked,
-- or with p_listing_id (the home a scanned label names) when the link is about
-- another home. Logs the view, unless a member of the household opens their own
-- link or the app says that nobody is looking (p_log false).
create function public.shared_helper_page(
	p_token text, p_log boolean default true, p_listing_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_link public.helper_link;
begin
	if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
		return null;
	end if;

	select * into v_link
	from public.helper_link
	where token = p_token and revoked_at is null and expires_at > now();
	if not found or (p_listing_id is not null and not exists (
		select 1 from public.move_plan mp
		where mp.id = v_link.plan_id and mp.listing_id = p_listing_id
	)) then
		return null;
	end if;

	if p_log and private.current_household_id() is distinct from v_link.household_id then
		insert into public.helper_link_view (helper_link_id, household_id)
		values (v_link.id, v_link.household_id);
	end if;

	return private.helper_payload(v_link.plan_id)
		|| jsonb_build_object('language', v_link.language);
end;
$$;

revoke all on function public.shared_helper_page(text, boolean, uuid) from public;
grant execute on function public.shared_helper_page(text, boolean, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.helper_link enable row level security;
alter table public.helper_link_view enable row level security;

revoke all on public.helper_link, public.helper_link_view from anon, authenticated;

-- Links are made by create_helper_link() and extended by extend_helper_link(). Members see them, revoke them and
-- delete them; a revoked link cannot be brought back.
grant select, delete on public.helper_link to authenticated;
grant update (revoked_at) on public.helper_link to authenticated;
grant select on public.helper_link_view to authenticated;

create policy "Members can read their household's helper links"
	on public.helper_link for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can revoke helper links"
	on public.helper_link for update to authenticated
	using (
		household_id = (select private.current_household_id())
		and revoked_at is null
	)
	with check (
		household_id = (select private.current_household_id())
		and revoked_at is not null
	);

create policy "Members can delete helper links"
	on public.helper_link for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can read views of their household's helper links"
	on public.helper_link_view for select to authenticated
	using (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- The member's data download (spec 10)
-- ---------------------------------------------------------------------------
-- Same as before (20261231224738_unpack_boxes.sql), plus "helper_link" under
-- each moving plan.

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
					),
					'moving_room', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mr), v_user_id, array['household_id', 'plan_id']
								) order by mr.created_at, mr.letter
							), '[]')
						from public.moving_room mr
						where mr.plan_id = mp.id and mr.household_id = v_household_id
					),
					'moving_piece', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mc), v_user_id,
									array['household_id', 'plan_id'], array['out_by', 'in_by']
								) order by mc.out_at, mc.furniture_id
							), '[]')
						from public.moving_piece mc
						where mc.plan_id = mp.id and mc.household_id = v_household_id
					),
					-- Links for helpers without their token, and views as timestamps only.
					'helper_link', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hl), v_user_id,
									array['household_id', 'plan_id', 'token'], array['created_by']
								)
								|| jsonb_build_object(
									'views', (
										select coalesce(jsonb_agg(v.viewed_at order by v.viewed_at), '[]')
										from public.helper_link_view v
										where v.helper_link_id = hl.id and v.household_id = v_household_id
									)
								) order by hl.created_at, hl.id
							), '[]')
						from public.helper_link hl
						where hl.plan_id = mp.id and hl.household_id = v_household_id
					),
					-- The pictures are on the boxes' page.
					'moving_box', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mb), v_user_id,
									array['household_id', 'plan_id'], array['created_by', 'updated_by', 'out_by', 'in_by', 'done_by']
								)
								|| jsonb_build_object(
									'moving_box_photo', (
										select coalesce(jsonb_agg(
												private.export_row(
													to_jsonb(bp), v_user_id,
													array['household_id', 'plan_id', 'box_id', 'path', 'small_path'],
													array['uploaded_by']
												) order by bp.taken_at, bp.id
											), '[]')
										from public.moving_box_photo bp
										where bp.box_id = mb.id and bp.household_id = v_household_id
											and bp.uploaded_at is not null
									)
								) order by mb.number
							), '[]')
						from public.moving_box mb
						where mb.plan_id = mp.id and mb.household_id = v_household_id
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
