-- Who to call about the move (spec 7.19, issue #396): a contact on a task of the
-- moving plan, what came of a call, and a reminder on the day to follow up.
-- The app that runs before this one reads and writes none of it.

create table public.move_contact (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	name text not null check (
		char_length(btrim(name)) between 1 and 80 and not private.has_personnummer(name)
	),
	-- Compact, as profile.phone: digits, with a leading + for a country code.
	phone text check (phone ~ '^(0[1-9][0-9]{5,8}|\+[1-9][0-9]{6,14})$'),
	email text check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
	-- What they are, in the household's words: "flyttfirma", "hyresvärd".
	role text check (char_length(role) between 1 and 60 and not private.has_personnummer(role)),
	created_at timestamptz not null default now(),
	constraint move_contact_reachable check (phone is not null or email is not null)
);

comment on table public.move_contact is
	'People and companies to call about a move (spec 7.19). Only the household sees them; deleted 90 days after the move, or when no task is about them.';

create index move_contact_plan_id_idx on public.move_contact (plan_id);
create index move_contact_household_id_idx on public.move_contact (household_id);

alter table public.move_contact enable row level security;

create policy "Members see their household's contacts"
	on public.move_contact for select to authenticated
	using (household_id = (select private.current_household_id()));

-- Written only by the functions below.
revoke all on public.move_contact from anon, authenticated;
grant select on public.move_contact to authenticated, service_role;

alter table public.move_task
	add column contact_id uuid references public.move_contact (id) on delete set null,
	-- What came of the latest call while the task is open; a task that is done says so itself.
	add column call_result text check (call_result in ('waiting', 'no_answer')),
	add column called_at timestamptz,
	add column called_by uuid references public.profile (id) on delete set null,
	-- While waiting: the day to get in touch again. Until then the task is not next.
	add column follow_up_on date,
	add constraint move_task_follow_up 
		check ((follow_up_on is not null) = coalesce(call_result = 'waiting', false)),
	-- Notes from calls are added to it.
	drop constraint move_task_note_check,
	add constraint move_task_note_check
		check (char_length(note) <= 2000 and not private.has_personnummer(note));

create index move_task_contact_id_idx on public.move_task (contact_id);
create index move_task_called_by_idx on public.move_task (called_by);

-- A contact that no task is about any more is deleted: the number is someone else's.
create function private.drop_unused_move_contact()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.move_contact c
	where c.id = old.contact_id
		and not exists (select 1 from public.move_task t where t.contact_id = c.id);
	return null;
end;
$$;

revoke all on function private.drop_unused_move_contact() from public;

create trigger move_task_contact_left
	after update of contact_id on public.move_task
	for each row when (old.contact_id is not null and old.contact_id is distinct from new.contact_id)
	execute function private.drop_unused_move_contact();

create trigger move_task_contact_gone
	after delete on public.move_task
	for each row when (old.contact_id is not null)
	execute function private.drop_unused_move_contact();

-- A call was to whoever the task was about. Without them, or with someone else,
-- it says nothing any more, and a task must not go on waiting for no one.
create function private.forget_move_call()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	new.call_result := null;
	new.follow_up_on := null;
	new.called_at := null;
	new.called_by := null;
	return new;
end;
$$;

revoke all on function private.forget_move_call() from public;

create trigger move_task_forget_call
	before update of contact_id on public.move_task
	for each row when (old.contact_id is not null and old.contact_id is distinct from new.contact_id)
	execute function private.forget_move_call();

-- Who a task is about: one that the plan has (p_contact), written anew
-- (p_contact null) or changed (the task's own). All null takes it off the task.
create function public.set_move_contact(
	p_task uuid,
	p_contact uuid,
	p_name text default null,
	p_phone text default null,
	p_email text default null,
	p_role text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
	v_plan_id uuid;
	v_contact uuid := p_contact;
begin
	select t.plan_id into v_plan_id from public.move_task t
	where t.id = p_task and t.household_id = v_household_id;
	if v_plan_id is null then
		raise exception 'move_task_not_found' using errcode = 'P0001';
	end if;
	if v_contact is not null then
		if not exists (
			select 1 from public.move_contact c where c.id = v_contact and c.plan_id = v_plan_id
		) then
			raise exception 'move_contact_not_found' using errcode = 'P0001';
		end if;
		if p_name is not null then
			update public.move_contact
			set name = p_name, phone = p_phone, email = p_email, role = p_role
			where id = v_contact;
		end if;
	elsif p_name is not null then
		if (select count(*) from public.move_contact c where c.plan_id = v_plan_id) >= 100 then
			raise exception 'too_many_move_contacts' using errcode = 'P0001';
		end if;
		insert into public.move_contact (household_id, plan_id, name, phone, email, role)
		values (v_household_id, v_plan_id, p_name, p_phone, p_email, p_role)
		returning id into v_contact;
	end if;
	update public.move_task set contact_id = v_contact where id = p_task;
end;
$$;

revoke all on function public.set_move_contact(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.set_move_contact(uuid, uuid, text, text, text, text) to authenticated;

-- A task's note with one more line, last; the same line twice is a double tap.
create function private.with_note_line(p_note text, p_line text)
returns text
language sql
immutable
set search_path = ''
as $$
	select case
		when p_line is null or right(p_note, char_length(p_line)) = p_line then p_note
		else concat_ws(E'\n', nullif(p_note, ''), p_line)
	end;
$$;

revoke all on function private.with_note_line(text, text) from public;

-- What came of a call: 'done' ticks the task, 'waiting' rests it until
-- p_follow_up_on, 'no_answer' only says so, and null ends the wait.
-- p_same_call only moves the day: whoever called, and when, stay.
-- p_note is what was written during the call, signed.
create function public.log_move_call(
	p_task uuid,
	p_result text,
	p_follow_up_on date default null,
	p_same_call boolean default false,
	p_note text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_new_call boolean := p_result is not null and not coalesce(p_same_call, false);
begin
	if p_result is not null and p_result not in ('done', 'waiting', 'no_answer') then
		raise exception 'invalid_call_result' using errcode = 'P0001';
	end if;
	update public.move_task
	set
		call_result = nullif(p_result, 'done'),
		follow_up_on = case when p_result = 'waiting' then p_follow_up_on end,
		called_at = case when v_new_call then now() else called_at end,
		called_by = case when v_new_call then auth.uid() else called_by end,
		done_at = case when p_result = 'done' then now() else done_at end,
		note = private.with_note_line(note, p_note)
	where id = p_task and household_id = private.current_household_id();
	if not found then
		raise exception 'move_task_not_found' using errcode = 'P0001';
	end if;
end;
$$;

revoke all on function public.log_move_call(uuid, text, date, boolean, text) from public, anon;
grant execute on function public.log_move_call(uuid, text, date, boolean, text) to authenticated;

-- The undo of a call: the task as it was before it, open again.
create function public.restore_move_call(
	p_task uuid,
	p_result text,
	p_follow_up_on date,
	p_called_at timestamptz,
	p_called_by uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_household_id uuid := private.current_household_id();
begin
	update public.move_task
	set
		call_result = p_result,
		follow_up_on = p_follow_up_on,
		called_at = p_called_at,
		-- Whoever has left the household meanwhile is no one.
		called_by = (
			select p.id from public.profile p
			where p.id = p_called_by and p.household_id = v_household_id
		),
		done_at = null
	where id = p_task and household_id = v_household_id;
	if not found then
		raise exception 'move_task_not_found' using errcode = 'P0001';
	end if;
end;
$$;

revoke all on function public.restore_move_call(uuid, text, date, timestamptz, uuid) from public, anon;
grant execute on function public.restore_move_call(uuid, text, date, timestamptz, uuid) to authenticated;

-- A note from a call goes last in the task's note; two members writing at once both keep theirs.
create function public.add_move_task_note(p_task uuid, p_text text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
	update public.move_task
	set note = private.with_note_line(note, p_text)
	where id = p_task and household_id = private.current_household_id();
	if not found then
		raise exception 'move_task_not_found' using errcode = 'P0001';
	end if;
end;
$$;

revoke all on function public.add_move_task_note(uuid, text) from public, anon;
grant execute on function public.add_move_task_note(uuid, text) to authenticated;

-- The privacy notice promises it: gone 90 days after the move-in date.
create function public.prune_move_contacts()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
	v_count integer;
begin
	delete from public.move_contact c
	using public.move_plan mp
	where mp.id = c.plan_id
		and mp.move_in_on < (now() at time zone 'Europe/Stockholm')::date - 90;
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

revoke all on function public.prune_move_contacts() from public, anon, authenticated;
grant execute on function public.prune_move_contacts() to service_role;

-- As in 20261231224738_unpack_boxes.sql, with the day to follow up a call
-- (lead_days 0 for that day). It is sent within three days of it, and a task
-- with one that day gets no other reminder.
create or replace function public.pending_move_reminders()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(recipient), '[]'::jsonb)
	from (
		select jsonb_build_object(
			'user_id', p.id,
			'language', p.language,
			'preferences', jsonb_build_object(
				'quiet_hours_start', up.quiet_hours_start,
				'quiet_hours_end', up.quiet_hours_end,
				'time_zone', up.time_zone
			),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'tasks', tasks.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select coalesce(
				(select z.name from pg_catalog.pg_timezone_names z where z.name = up.time_zone),
				'Europe/Stockholm'
			) as name
		) zone
		cross join lateral (
			select (now() at time zone zone.name)::date as today
		) local
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', t.id,
				'kind', t.kind,
				'title', t.title,
				'due_on', due.on_day,
				'follow_up', due.follow_up,
				'contact', (select c.name from public.move_contact c where c.id = t.contact_id),
				'home_of', t.home_of,
				'home_name', (
					select coalesce(nullif(h.display_name, ''), h.email)
					from public.profile h where h.id = t.home_of
				),
				'listing_id', mp.listing_id,
				'boxes_left', closed.boxes,
				'lead_days', leads.list
			) order by due.on_day, t.id) as list
			from public.move_task t
			join public.move_plan mp on mp.id = t.plan_id
			cross join lateral (
				select coalesce(t.call_result = 'waiting'
					and local.today between t.follow_up_on and t.follow_up_on + 2
					and not exists (
						select 1 from public.move_reminder r
						where r.task_id = t.id and r.user_id = p.id
							and r.due_on = t.follow_up_on and r.lead_days = 0
					), false) as follow_up
			) called
			cross join lateral (
				select called.follow_up,
					case when called.follow_up then t.follow_up_on else t.due_on end as on_day
			) due
			cross join lateral (
				select jsonb_agg(lead order by lead desc) as list
				from unnest(
					case
						when due.follow_up then array[0]
						when t.kind = 'notice' then array[14, 7, 1, 0]
						when t.kind = 'boxes' then array[0]
						else array[7, 1]
					end
				) as lead
				where due.follow_up
					or (t.follow_up_on is distinct from local.today
					and local.today >= t.due_on - lead
					and t.due_on - lead > (t.due_set_at at time zone zone.name)::date
					and not exists (
						select 1 from public.move_reminder r
						where r.task_id = t.id and r.user_id = p.id
							and r.due_on = t.due_on and r.lead_days = lead
					))
			) leads
			cross join lateral (
				select count(*) as boxes from public.moving_box b
				where t.kind = 'boxes' and b.plan_id = t.plan_id and b.done_as is null
			) closed
			where t.household_id = p.household_id
				and t.done_at is null
				and (t.assignee_id is null or t.assignee_id = p.id)
				and (due.follow_up or local.today <= t.due_on)
				and leads.list is not null
				and (t.kind <> 'boxes' or closed.boxes > 0)
				and (
					select st.status from public.listing_status st
					where st.listing_id = mp.listing_id
					order by st.changed_at desc, st.id desc
					limit 1
				) = 'signed'
		) tasks
		where p.household_id is not null
			and tasks.list is not null
	) recipients;
$$;

-- As in 20270101123519_invite_friends.sql, with the contacts.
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
					-- What each member thinks of the home, which both can see.
					'listing_opinion', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(op), v_user_id,
									array['household_id', 'listing_id', 'noticed_at'],
									array['user_id', 'asked_by']
								) order by op.user_id = v_user_id desc, op.stage
							), '[]')
						from public.listing_opinion op
						where op.listing_id = l.id and op.household_id = v_household_id
							and num_nonnulls(op.answer, op.asked_at) > 0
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
					'plan_correction', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(po), v_user_id, array['household_id', 'listing_id']
								) order by po.plan_url
							), '[]')
						from public.plan_correction po
						where po.listing_id = l.id and po.household_id = v_household_id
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
									array['household_id', 'plan_id'], array['assignee_id', 'home_of', 'called_by']
								) order by mt.due_on, mt.id
							), '[]')
						from public.move_task mt
						where mt.plan_id = mp.id and mt.household_id = v_household_id
					),
					'move_contact', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mk), v_user_id, array['household_id', 'plan_id']
								) order by mk.created_at, mk.id
							), '[]')
						from public.move_contact mk
						where mk.plan_id = mp.id and mk.household_id = v_household_id
					),
					'move_item', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mi), v_user_id,
									array['household_id', 'plan_id'], array['assignee_id', 'done_by']
								) order by mi.list, mi.created_at, mi.id
							), '[]')
						from public.move_item mi
						where mi.plan_id = mp.id and mi.household_id = v_household_id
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
					-- What friends are asked to help with, and who comes to what.
					'move_part', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(pt), v_user_id, array['household_id', 'plan_id']
								) order by pt.day, pt.starts_at nulls last, pt.created_at, pt.id
							), '[]')
						from public.move_part pt
						where pt.plan_id = mp.id and pt.household_id = v_household_id
					),
					-- What they told friends is heavy.
					'move_heavy', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(hv), v_user_id, array['household_id', 'plan_id']
								) order by hv.created_at, hv.id
							), '[]')
						from public.move_heavy hv
						where hv.plan_id = mp.id and hv.household_id = v_household_id
					),
					'move_invite', (
						select jsonb_build_object(
								'open', i.open, 'opened_at', i.opened_at, 'show_times', i.show_times,
								'show_addresses', i.show_addresses, 'addresses_to', i.addresses_to,
								'show_names', i.show_names, 'keep_days', i.keep_days
							)
						from public.move_invite i
						where i.plan_id = mp.id and i.household_id = v_household_id
					),
					'move_helper', (
						select coalesce(jsonb_agg(
								private.export_row(
									to_jsonb(mh), v_user_id,
									array['household_id', 'plan_id', 'guest_id'], array['created_by']
								)
								|| jsonb_build_object(
									'parts', (
										select coalesce(jsonb_agg(hp.part_id order by hp.part_id), '[]')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
									),
									-- When they can, for those they come to only part of the time.
									'stays', (
										select coalesce(jsonb_object_agg(
												hp.part_id, private.stay_payload(hp.stays_from, hp.stays_until)
											), '{}')
										from public.move_helper_part hp
										where hp.helper_id = mh.id and hp.household_id = v_household_id
											and (hp.stays_from is not null or hp.stays_until is not null)
									)
								) order by mh.created_at, mh.id
							), '[]')
						from public.move_helper mh
						where mh.plan_id = mp.id and mh.household_id = v_household_id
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
