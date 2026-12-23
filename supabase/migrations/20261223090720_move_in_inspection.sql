-- The move-in inspection (issue #224, spec 7.19): on moving day the household
-- goes through the new home room by room, so that damage that was there from
-- the start cannot be blamed on them later. Rooms with how they are, a note and
-- photos; the meter readings; keys and tags handed over; and faults found later,
-- each with its own date. Shared by the household.
--
-- Photos work as the viewing's (20261222064112_viewing_photos.sql): the row
-- comes before the file, the files are in the same private bucket, and a
-- deleted row queues them in `viewing_photo_removal`.
--
-- Safe to apply while the current app runs: new tables, two new storage
-- policies, and public.export_my_data() also returns the inspection.

-- ---------------------------------------------------------------------------
-- The inspection, its rooms and the faults found later
-- ---------------------------------------------------------------------------

create table public.move_in_inspection (
	listing_id uuid primary key references public.listing (id) on delete cascade,
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- The date of the report.
	inspected_on date not null,
	-- Meter readings as they were read, units and all.
	electricity text
		check (char_length(electricity) <= 40 and not private.has_personnummer(electricity)),
	water text check (char_length(water) <= 40 and not private.has_personnummer(water)),
	heating text check (char_length(heating) <= 40 and not private.has_personnummer(heating)),
	-- How many were handed over; null until counted.
	keys smallint check (keys between 0 and 99),
	tags smallint check (tags between 0 and 99),
	-- Null once that account is deleted: the report stays with the household.
	created_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	updated_by uuid default auth.uid() references public.profile (id) on delete set null,
	updated_at timestamptz not null default now(),
	-- What the rows below point at, so that they cannot be another household's.
	unique (listing_id, household_id)
);

comment on table public.move_in_inspection is
	'A household''s inspection of a home on moving in (spec 7.19).';

create table public.inspection_room (
	-- Made in the browser, so sending a new room again adds no second one.
	id uuid primary key,
	listing_id uuid not null,
	household_id uuid not null default private.current_household_id(),
	-- What the app calls it unless it was renamed; 'other' is a member's own.
	kind text not null
		check (kind in ('hall', 'kitchen', 'bathroom', 'living_room', 'bedroom', 'other')),
	-- "Bedroom 2", where there are several.
	number smallint check (number between 1 and 20),
	name text
		check (char_length(btrim(name)) between 1 and 60 and not private.has_personnummer(name)),
	position smallint not null default 0 check (position between 0 and 999),
	-- Good, or has faults; null until looked at.
	condition text check (condition in ('good', 'faults')),
	note text check (char_length(note) <= 1000 and not private.has_personnummer(note)),
	created_at timestamptz not null default now(),
	updated_by uuid default auth.uid() references public.profile (id) on delete set null,
	updated_at timestamptz not null default now(),
	check (kind <> 'other' or name is not null),
	unique (id, listing_id),
	foreign key (listing_id, household_id)
		references public.move_in_inspection (listing_id, household_id) on delete cascade
);

comment on table public.inspection_room is
	'A room of a move-in inspection (spec 7.19).';

create index inspection_room_listing_id_idx on public.inspection_room (listing_id, household_id);
create index inspection_room_household_id_idx on public.inspection_room (household_id);
create index inspection_room_updated_by_idx on public.inspection_room (updated_by);

create table public.inspection_fault (
	id uuid primary key,
	listing_id uuid not null,
	household_id uuid not null default private.current_household_id(),
	room_id uuid,
	body text not null
		check (char_length(btrim(body)) between 1 and 500 and not private.has_personnummer(body)),
	found_on date not null,
	created_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	unique (id, listing_id),
	foreign key (listing_id, household_id)
		references public.move_in_inspection (listing_id, household_id) on delete cascade,
	-- A removed room leaves the fault, without a room.
	foreign key (room_id, listing_id)
		references public.inspection_room (id, listing_id) on delete set null (room_id)
);

comment on table public.inspection_fault is
	'A fault found after the move-in inspection, with the day it was found (spec 7.19).';

create index inspection_fault_listing_id_idx on public.inspection_fault (listing_id, household_id);
create index inspection_fault_household_id_idx on public.inspection_fault (household_id);
create index inspection_fault_room_id_idx on public.inspection_fault (room_id);
create index inspection_fault_created_by_idx on public.inspection_fault (created_by);

-- The listing must belong to the household. Security definer to see the
-- listing whatever RLS allows.
create function private.check_move_in_inspection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not exists (
		select 1 from public.listing l
		where l.id = new.listing_id and l.household_id = new.household_id
	) then
		raise exception 'listing_not_in_household' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

revoke all on function private.check_move_in_inspection() from public;

create trigger move_in_inspection_check
	before insert on public.move_in_inspection
	for each row execute function private.check_move_in_inspection();

-- Who changed the row last and when.
create function private.stamp_inspection_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	-- Without a signed-in member it is an account's deletion clearing a name, and
	-- clearing one must not count as the other member changing anything.
	if auth.uid() is not null and (to_jsonb(new) - array['updated_by', 'updated_at', 'created_by'])
		is distinct from (to_jsonb(old) - array['updated_by', 'updated_at', 'created_by'])
	then
		new.updated_by := auth.uid();
		new.updated_at := now();
	end if;
	return new;
end;
$$;

revoke all on function private.stamp_inspection_change() from public;

create trigger move_in_inspection_stamp
	before update on public.move_in_inspection
	for each row execute function private.stamp_inspection_change();

create trigger inspection_room_stamp
	before update on public.inspection_room
	for each row execute function private.stamp_inspection_change();

-- A home has room for 30 rooms and 100 faults.
create function private.limit_inspection_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count bigint;
begin
	-- Locked, so two phones cannot both take the last place.
	perform 1 from public.move_in_inspection i
		where i.listing_id = new.listing_id
		for no key update;
	if tg_table_name = 'inspection_room' then
		select count(*) into v_count from public.inspection_room r
			where r.listing_id = new.listing_id and r.id <> new.id;
		if v_count >= 30 then
			raise exception 'too_many_rooms' using errcode = 'P0001';
		end if;
	else
		select count(*) into v_count from public.inspection_fault f
			where f.listing_id = new.listing_id and f.id <> new.id;
		if v_count >= 100 then
			raise exception 'too_many_faults' using errcode = 'P0001';
		end if;
	end if;
	return new;
end;
$$;

revoke all on function private.limit_inspection_rows() from public;

create trigger inspection_room_limit
	before insert on public.inspection_room
	for each row execute function private.limit_inspection_rows();

create trigger inspection_fault_limit
	before insert on public.inspection_fault
	for each row execute function private.limit_inspection_rows();

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------

create table public.inspection_photo (
	-- Made in the browser, so sending the same photo again adds no second one.
	id uuid primary key,
	listing_id uuid not null,
	household_id uuid not null default private.current_household_id(),
	-- What it shows: a room, a fault found later, or neither (the home, a meter).
	room_id uuid,
	fault_id uuid,
	-- In the viewing-photos bucket; set by the trigger, never by the member.
	path text not null unique,
	small_path text not null unique,
	-- When it was taken, by the phone: it can reach the server much later.
	taken_at timestamptz not null default now(),
	uploaded_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	uploaded_at timestamptz,
	check (num_nonnulls(room_id, fault_id) <= 1),
	foreign key (listing_id, household_id)
		references public.move_in_inspection (listing_id, household_id) on delete cascade,
	foreign key (room_id, listing_id)
		references public.inspection_room (id, listing_id) on delete cascade,
	foreign key (fault_id, listing_id)
		references public.inspection_fault (id, listing_id) on delete cascade
);

comment on table public.inspection_photo is
	'Photos of a move-in inspection (spec 7.19); the files are in the viewing-photos bucket.';

create index inspection_photo_listing_id_idx on public.inspection_photo (listing_id, household_id);
create index inspection_photo_household_id_idx on public.inspection_photo (household_id);
create index inspection_photo_room_id_idx on public.inspection_photo (room_id);
create index inspection_photo_fault_id_idx on public.inspection_photo (fault_id);
create index inspection_photo_uploaded_by_idx on public.inspection_photo (uploaded_by);

-- The database names the files, and a home has room for 80 photos.
create function private.check_inspection_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- Locked, so two phones cannot both take the last place.
	perform 1 from public.move_in_inspection i
		where i.listing_id = new.listing_id and i.household_id = new.household_id
		for no key update;
	-- A photo sent again meets its own row, which is not one more.
	if (select count(*) >= 80 from public.inspection_photo p
		where p.listing_id = new.listing_id and p.id <> new.id)
	then
		raise exception 'too_many_photos' using errcode = 'P0001';
	end if;
	new.path := new.household_id || '/' || new.listing_id || '/inspection/' || new.id || '.jpg';
	new.small_path :=
		new.household_id || '/' || new.listing_id || '/inspection/' || new.id || '-small.jpg';
	-- A phone's clock can be wrong; no photo is from the future.
	new.taken_at := least(coalesce(new.taken_at, now()), now());
	-- Sent again after its row was cleared away: the files are wanted after all.
	delete from public.viewing_photo_removal r where r.path in (new.path, new.small_path);
	return new;
end;
$$;

revoke all on function private.check_inspection_photo() from public;

create trigger inspection_photo_check
	before insert on public.inspection_photo
	for each row execute function private.check_inspection_photo();

-- Fires for cascades too: a removed room, fault, listing or household queues
-- its photos. The same queue as the viewing's photos, which the app empties.
create trigger inspection_photo_removal
	after delete on public.inspection_photo
	for each row execute function private.queue_viewing_photo_removal();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.move_in_inspection enable row level security;
alter table public.inspection_room enable row level security;
alter table public.inspection_fault enable row level security;
alter table public.inspection_photo enable row level security;

revoke all on public.move_in_inspection from anon, authenticated;
revoke all on public.inspection_room from anon, authenticated;
revoke all on public.inspection_fault from anon, authenticated;
revoke all on public.inspection_photo from anon, authenticated;

grant select, delete on public.move_in_inspection to authenticated;
grant insert (listing_id, inspected_on) on public.move_in_inspection to authenticated;
grant update (inspected_on, electricity, water, heating, keys, tags)
	on public.move_in_inspection to authenticated;

grant select, delete on public.inspection_room to authenticated;
grant insert (id, listing_id, kind, number, name, position, condition, note)
	on public.inspection_room to authenticated;
grant update (name, condition, note) on public.inspection_room to authenticated;

grant select, delete on public.inspection_fault to authenticated;
grant insert (id, listing_id, room_id, body, found_on) on public.inspection_fault to authenticated;
grant update (room_id, body, found_on) on public.inspection_fault to authenticated;

grant select, delete on public.inspection_photo to authenticated;
grant insert (id, listing_id, room_id, fault_id, taken_at)
	on public.inspection_photo to authenticated;
grant update (uploaded_at) on public.inspection_photo to authenticated;
grant select, delete on public.inspection_photo to service_role;

create policy "Members can see their household's inspections"
	on public.move_in_inspection for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can start inspections in their household"
	on public.move_in_inspection for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can change their household's inspections"
	on public.move_in_inspection for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's inspections"
	on public.move_in_inspection for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see their household's inspection rooms"
	on public.inspection_room for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add inspection rooms to their household"
	on public.inspection_room for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can change their household's inspection rooms"
	on public.inspection_room for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's inspection rooms"
	on public.inspection_room for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see their household's inspection faults"
	on public.inspection_fault for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add inspection faults to their household"
	on public.inspection_fault for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can change their household's inspection faults"
	on public.inspection_fault for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's inspection faults"
	on public.inspection_fault for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can see their household's inspection photos"
	on public.inspection_photo for select to authenticated
	using (household_id = (select private.current_household_id()));
create policy "Members can add inspection photos to their household"
	on public.inspection_photo for insert to authenticated
	with check (household_id = (select private.current_household_id()));
create policy "Members can mark their household's inspection photos as uploaded"
	on public.inspection_photo for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));
create policy "Members can remove their household's inspection photos"
	on public.inspection_photo for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- The files, going by the photo's row, as for the viewing's photos.
create policy "Members can see their household's inspection photo files"
	on storage.objects for select to authenticated
	using (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.inspection_photo p where objects.name in (p.path, p.small_path)
		)
	);

create policy "Members can upload files for their household's inspection photos"
	on storage.objects for insert to authenticated
	with check (
		bucket_id = 'viewing-photos'
		and exists (
			select 1 from public.inspection_photo p where objects.name in (p.path, p.small_path)
		)
	);

-- Starts the inspection with its first rooms, in one go. When the other member
-- started it a moment ago, theirs stands and nothing is added.
create function public.start_move_in_inspection(p_listing uuid, p_on date, p_rooms jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
	insert into public.move_in_inspection (listing_id, inspected_on)
	values (p_listing, p_on)
	on conflict (listing_id) do nothing;
	if not found then
		return;
	end if;
	insert into public.inspection_room (id, listing_id, kind, number, position)
	select r.id, p_listing, r.kind, r.number, r.position
	from jsonb_to_recordset(p_rooms) as r (id uuid, kind text, number smallint, position smallint);
end;
$$;

revoke all on function public.start_move_in_inspection(uuid, date, jsonb) from public, anon;
grant execute on function public.start_move_in_inspection(uuid, date, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261222175827_summary_contact_household_move_in.sql), plus
-- "move_in_inspection" under each listing.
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
	v_listings jsonb := '[]';
	v_move_plans jsonb := '[]';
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

		-- The household's housing queues, the other member's as "other member".
		select coalesce(jsonb_agg(
				private.export_row(to_jsonb(q), v_user_id, array['household_id'], array['user_id'])
				order by q.created_at, q.id
			), '[]')
		into v_queues
		from public.housing_queue q
		where q.household_id = v_household_id;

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
		'listing', v_listings,
		'move_plan', v_move_plans,
		'message_template', v_templates,
		'share_link', v_share_links
	);
end;
$$;
