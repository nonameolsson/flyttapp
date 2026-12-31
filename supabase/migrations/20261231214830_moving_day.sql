-- Moving day (issues #378 and #355, spec 7.19): each room that boxes go to has a
-- letter and a tape colour, the same on its labels and on its door, and boxes and
-- furniture are ticked off as they leave the old home and reach the new one.
--
-- Safe to apply while the current app runs: two new tables, new columns that it
-- does not read, a trigger that now ignores those columns, and
-- public.export_my_data() also returns them.

-- ---------------------------------------------------------------------------
-- Rooms
-- ---------------------------------------------------------------------------

create table public.moving_room (
	id uuid primary key default gen_random_uuid(),
	plan_id uuid not null,
	household_id uuid not null,
	-- As it was first written on a box; the boxes keep the name themselves.
	name text not null
		check (char_length(btrim(name)) between 1 and 60 and not private.has_personnummer(name)),
	-- May be on a printed label, so it never changes.
	letter text not null check (letter ~ '^[A-ZÅÄÖ]{1,2}[0-9]{0,2}$'),
	-- The tape the household has chosen; null until it has.
	tape text check (tape in (
		'red', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'brown', 'black', 'white', 'silver'
	)),
	created_at timestamptz not null default now(),
	constraint moving_room_letter_key unique (plan_id, letter),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade
);

comment on table public.moving_room is
	'The letter and tape colour of each room that moving boxes go to (spec 7.19).';

create unique index moving_room_name_key on public.moving_room (plan_id, lower(btrim(name)));
create index moving_room_plan_id_idx on public.moving_room (plan_id, household_id);
create index moving_room_household_id_idx on public.moving_room (household_id);

-- A free letter for a room: K for Kök, S1 for Sovrum 1, KO for Kontor when K is
-- taken. Null when none is left, which takes about a hundred rooms.
create function private.free_room_letter(p_plan_id uuid, p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
	with room as (
		-- upper() leaves these as they are in some locales.
		select
			coalesce(nullif(regexp_replace(
				translate(upper(p_name), 'åäöéèüáàæøÉÈÜÁÀÆØ', 'ÅÄÖEEUAAÄÖEEUAAÄÖ'), '[^A-ZÅÄÖ]', '', 'g'
			), ''), 'R') as letters,
			coalesce(substring(btrim(p_name) from '([0-9]{1,2})$'), '') as digits
	), candidate as (
		select 1 as step, 0 as n, left(letters, 1) || digits as letter from room
		union all
		select 2, n, left(letters, 1) || substr(letters, n, 1) || digits
			from room, generate_series(2, char_length(letters)) n
		union all
		select 3, n, left(letters, 1) || n from room, generate_series(2, 99) n
	)
	select c.letter from candidate c
		where not exists (
			select 1 from public.moving_room r where r.plan_id = p_plan_id and r.letter = c.letter
		)
		order by c.step, c.n
		limit 1;
$$;

revoke all on function private.free_room_letter(uuid, text) from public;

-- The first box that goes to a room gives the room its letter.
create function private.letter_moving_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_letter text;
begin
	-- Locked, so two phones cannot give two rooms the same letter.
	perform 1 from public.move_plan p
		where p.id = new.plan_id and p.household_id = new.household_id
		for no key update;
	if not found or exists (
		select 1 from public.moving_room r
			where r.plan_id = new.plan_id and lower(btrim(r.name)) = lower(btrim(new.room))
	) then
		return null;
	end if;
	v_letter := private.free_room_letter(new.plan_id, new.room);
	-- Without one the box is saved all the same.
	if v_letter is not null then
		insert into public.moving_room (plan_id, household_id, name, letter)
			values (new.plan_id, new.household_id, btrim(new.room), v_letter);
	end if;
	return null;
end;
$$;

revoke all on function private.letter_moving_room() from public;

create trigger moving_box_room_letter
	after insert or update of room on public.moving_box
	for each row when (new.room is not null)
	execute function private.letter_moving_room();

-- The rooms of the boxes there already are, in the order of the boxes.
do $$
declare
	v_box record;
begin
	for v_box in
		select b.plan_id, b.household_id, btrim(b.room) as room
			from public.moving_box b where b.room is not null
			order by b.plan_id, b.number
	loop
		insert into public.moving_room (plan_id, household_id, name, letter)
			select v_box.plan_id, v_box.household_id, v_box.room, l.letter
			from (select private.free_room_letter(v_box.plan_id, v_box.room) as letter) l
			where l.letter is not null and not exists (
				select 1 from public.moving_room r
				where r.plan_id = v_box.plan_id and lower(btrim(r.name)) = lower(v_box.room)
			);
	end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ticks
-- ---------------------------------------------------------------------------

alter table public.moving_box
	-- When it left the old home and when it reached the new one, by the phone.
	add column out_at timestamptz,
	add column out_by uuid references public.profile (id) on delete set null,
	add column in_at timestamptz,
	add column in_by uuid references public.profile (id) on delete set null,
	add constraint moving_box_in_is_out check (in_at is null or out_at is not null);

create index moving_box_out_by_idx on public.moving_box (out_by);
create index moving_box_in_by_idx on public.moving_box (in_by);

-- Furniture has a row here once it is ticked: the same pieces come along on
-- the household's next move too.
create table public.moving_piece (
	plan_id uuid not null,
	furniture_id uuid not null references public.furniture (id) on delete cascade,
	household_id uuid not null default private.current_household_id(),
	out_at timestamptz,
	out_by uuid references public.profile (id) on delete set null,
	in_at timestamptz,
	in_by uuid references public.profile (id) on delete set null,
	primary key (plan_id, furniture_id),
	foreign key (plan_id, household_id)
		references public.move_plan (id, household_id) on delete cascade,
	constraint moving_piece_in_is_out check (in_at is null or out_at is not null)
);

comment on table public.moving_piece is
	'Furniture ticked off on moving day (spec 7.19).';

create index moving_piece_plan_id_idx on public.moving_piece (plan_id, household_id);
create index moving_piece_furniture_id_idx on public.moving_piece (furniture_id);
create index moving_piece_household_id_idx on public.moving_piece (household_id);
create index moving_piece_out_by_idx on public.moving_piece (out_by);
create index moving_piece_in_by_idx on public.moving_piece (in_by);

-- The first tick counts, who made it is the member's own name, and no tick is
-- from the future. What has reached the new home has left the old one: a tick
-- there counts as both, and taking it back takes both back.
create function private.stamp_moving_ticks()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if old.out_at is not null and new.out_at is not null then
		new.out_at := old.out_at;
	end if;
	if old.in_at is not null and new.in_at is not null then
		new.in_at := old.in_at;
	end if;
	-- least() passes over a null, which here is no tick.
	new.out_at := case when new.out_at is not null then least(new.out_at, now()) end;
	new.in_at := case when new.in_at is not null then least(new.in_at, now()) end;
	if old.out_at is not null and new.out_at is null then
		new.in_at := null;
	elsif old.in_at is not null and new.in_at is null and old.in_at = old.out_at then
		new.out_at := null;
	elsif new.in_at is not null and new.out_at is null then
		new.out_at := new.in_at;
	end if;
	if new.out_at is distinct from old.out_at then
		new.out_by := case when new.out_at is not null then auth.uid() end;
	end if;
	if new.in_at is distinct from old.in_at then
		new.in_by := case when new.in_at is not null then auth.uid() end;
	end if;
	return new;
end;
$$;

revoke all on function private.stamp_moving_ticks() from public;

create trigger moving_box_ticks
	before update of out_at, in_at on public.moving_box
	for each row execute function private.stamp_moving_ticks();
create trigger moving_piece_ticks
	before update of out_at, in_at on public.moving_piece
	for each row execute function private.stamp_moving_ticks();

-- A tick is not a change to what the box holds: "changed by" stays as it was.
drop trigger moving_box_stamp on public.moving_box;
create trigger moving_box_stamp
	before update of room, contents, fragile, heavy, open_first on public.moving_box
	for each row execute function private.stamp_inspection_change();

-- Only the household's own furniture. The same words for a piece that is gone
-- and for somebody else's.
create function private.check_moving_piece()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not exists (
		select 1 from public.furniture f
			where f.id = new.furniture_id and f.household_id = new.household_id
	) then
		raise exception 'furniture_gone' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_moving_piece() from public;

create trigger moving_piece_check
	before insert on public.moving_piece
	for each row execute function private.check_moving_piece();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.moving_room enable row level security;
alter table public.moving_piece enable row level security;

revoke all on public.moving_room from anon, authenticated;
revoke all on public.moving_piece from anon, authenticated;

grant update (out_at, in_at) on public.moving_box to authenticated;
-- The database gives the letters.
grant select, update (tape) on public.moving_room to authenticated;
grant select, insert (plan_id, furniture_id), update (out_at, in_at)
	on public.moving_piece to authenticated;

create policy "Members can see their household's moving rooms"
	on public.moving_room for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can choose the tape of their household's moving rooms"
	on public.moving_room for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can see their household's ticked furniture"
	on public.moving_piece for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add ticked furniture to their household"
	on public.moving_piece for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can tick their household's furniture"
	on public.moving_piece for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261231095949_moving_boxes.sql), plus "moving_room" and
-- "moving_piece" under each moving plan, and who ticked a box.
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
					-- The pictures are on the boxes' page.
					'moving_box', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mb), v_user_id,
									array['household_id', 'plan_id'], array['created_by', 'updated_by', 'out_by', 'in_by']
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
