-- The moving plan (issue #199, spec 7.19): once a home is signed, the
-- household gets a shared checklist with dates for everything until they have
-- moved in, and reminders before each date.
--
-- The app works out the first dates (src/lib/move-plan.ts) and the members
-- change what they like. A date changed by hand stays when the move-in date
-- moves. Nothing is created or switched off without a member's tap.
--
-- No personal identity numbers, account numbers or contracts are stored.
--
-- Safe to apply while the current app runs: new tables and functions, two
-- user_preferences columns with defaults, wider checks, and functions that
-- keep what they return (public.export_my_data() returns two more keys).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.move_plan (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	-- The home they move to; one plan per home.
	listing_id uuid not null unique references public.listing (id) on delete cascade,
	move_in_on date not null,
	created_by uuid default auth.uid() references public.profile (id) on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

comment on table public.move_plan is
	'A household''s plan for moving to a signed home (spec 7.19).';

create index move_plan_household_id_idx on public.move_plan (household_id);
create index move_plan_created_by_idx on public.move_plan (created_by);

create table public.move_task (
	id uuid primary key default gen_random_uuid(),
	household_id uuid not null default private.current_household_id()
		references public.household (id) on delete cascade,
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	-- The list is kept in src/lib/move-plan.ts (MOVE_TASK_KINDS), which names
	-- each kind in the reader's language; 'custom' is a member's own task.
	kind text not null default 'custom' check (kind in (
		'notice', 'contract', 'movers', 'electricity', 'broadband', 'insurance', 'mail',
		'cleaning', 'photos', 'registration', 'keys', 'custom'
	)),
	-- The member's own title; null shows the kind's.
	title text check (
		char_length(btrim(title)) between 1 and 120 and not private.has_personnummer(title)
	),
	-- Null until someone has filled it in.
	due_on date,
	-- Whether a member changed the date: it then stays when the move-in date moves.
	due_changed boolean not null default false,
	-- Set by the database when due_on changes: no reminder is sent for a lead
	-- time that had already passed by then.
	due_set_at timestamptz not null default now(),
	-- Who does it; null means both.
	assignee_id uuid references public.profile (id) on delete set null,
	-- Whose old home the task is about; null when both leave it, or it is about
	-- none. Not who does it: either member can clean the other's.
	home_of uuid references public.profile (id) on delete set null,
	-- For the tasks about a rented home they leave: its notice period, which
	-- their dates are worked out from.
	notice_months smallint check (notice_months between 1 and 12),
	note text check (char_length(note) <= 500 and not private.has_personnummer(note)),
	done_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),

	constraint move_task_titled check (kind <> 'custom' or title is not null)
);

comment on table public.move_task is
	'The tasks of a moving plan, shared by the household (spec 7.19).';

create index move_task_plan_id_idx on public.move_task (plan_id);
create index move_task_household_id_idx on public.move_task (household_id);
create index move_task_assignee_id_idx on public.move_task (assignee_id);
create index move_task_home_of_idx on public.move_task (home_of);

create table public.move_reminder (
	id uuid primary key default gen_random_uuid(),
	task_id uuid not null references public.move_task (id) on delete cascade,
	-- A task for both reminds each of them.
	user_id uuid not null references public.profile (id) on delete cascade,
	-- Moving the date makes new reminders.
	due_on date not null,
	lead_days smallint not null check (lead_days between 0 and 60),
	created_at timestamptz not null default now(),
	-- Null while the reminder is being sent.
	sent_at timestamptz,
	unique (task_id, user_id, due_on, lead_days)
);

comment on table public.move_reminder is
	'Reminders sent before a moving task''s date; each at most once per member (spec 7.19).';

create index move_reminder_user_id_idx on public.move_reminder (user_id);

-- The listing must belong to the plan's household. Security definer to see
-- the listing whatever RLS allows.
create function private.check_move_plan()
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
	new.updated_at := now();
	return new;
end;
$$;

revoke all on function private.check_move_plan() from public;

create trigger move_plan_check
	before insert or update on public.move_plan
	for each row execute function private.check_move_plan();

-- A task belongs to a plan of its household and to one of its members, or both.
create function private.check_move_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if not exists (
		select 1 from public.move_plan p
		where p.id = new.plan_id and p.household_id = new.household_id
	) then
		raise exception 'move_plan_not_in_household' using errcode = 'P0001';
	end if;
	if exists (
		select 1 from unnest(array[new.assignee_id, new.home_of]) as member (id)
		where member.id is not null and not exists (
			select 1 from public.profile p
			where p.id = member.id and p.household_id = new.household_id
		)
	) then
		raise exception 'move_member_not_in_household' using errcode = 'P0001';
	end if;
	if tg_op = 'INSERT' or new.due_on is distinct from old.due_on then
		new.due_set_at := now();
	end if;
	new.updated_at := now();
	return new;
end;
$$;

revoke all on function private.check_move_task() from public;

create trigger move_task_check
	before insert or update on public.move_task
	for each row execute function private.check_move_task();

-- Moving-plan reminders are also kept in the in-app list (the kinds of
-- 20261221194537_household_changed_notice.sql, plus 'move').
alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move'
		)
	);

-- The hourly run records the stage too (issue #118).
alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'queue_reminders',
		'move_reminders', 'vacancy_pages', 'prune_notifications', 'summaries', 'surroundings'
	));

-- ---------------------------------------------------------------------------
-- After the move: is the search over?
-- ---------------------------------------------------------------------------

alter table public.user_preferences
	add column alerts_paused boolean not null default false,
	add column search_asked_plan_id uuid references public.move_plan (id) on delete set null;

comment on column public.user_preferences.alerts_paused is
	'The member said the search is over: no alerts, digests or vacancy page notices until they turn them on again (spec 7.19). Reminders still come.';
comment on column public.user_preferences.search_asked_plan_id is
	'The latest moving plan after which the member answered whether the search is over, so it is asked once.';

create index user_preferences_search_asked_plan_id_idx
	on public.user_preferences (search_asked_plan_id);

-- As in 20261221160000_daily_digest.sql, also when alerts are turned on again:
-- they start from now, not from the listings that came meanwhile.
create or replace function private.stamp_instant_alerts_from()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if (old.digest_mode = 'only' and new.digest_mode <> 'only')
		or (old.alerts_paused and not new.alerts_paused) then
		new.instant_alerts_from := now();
	elsif new.instant_alerts_from is distinct from old.instant_alerts_from then
		-- Only this trigger sets it.
		new.instant_alerts_from := old.instant_alerts_from;
	end if;
	return new;
end;
$$;

-- As in 20261221160000_daily_digest.sql, leaving out members whose alerts are paused.
create or replace function public.pending_alerts()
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
			'preferences', to_jsonb(up),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'listings', listings.list,
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select
				jsonb_agg(jsonb_build_object(
					'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
				)) as list,
				min(s.created_at) as since
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and not l.alerts_skipped
				and l.first_seen_at >= greatest(
					now() - interval '3 days',
					coalesce(subs.since, p.created_at),
					coalesce(up.instant_alerts_from, '-infinity'::timestamptz)
				)
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and not exists (
					select 1 from public.alert a where a.listing_id = l.id and a.user_id = p.id
				)
		) listings
		where p.household_id is not null
			and up.digest_mode <> 'only'
			and not up.alerts_paused
			and listings.list is not null
	) recipients;
$$;

-- As in 20261221160000_daily_digest.sql, leaving out members whose alerts are paused.
create or replace function public.pending_digests()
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
			'slot_at', slot.at,
			'since', since.at,
			'preferences', to_jsonb(up),
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
			'listings', coalesce(listings.list, '[]'::jsonb),
			'areas', (
				select coalesce(jsonb_agg(jsonb_build_object(
					'name', a.name, 'center_lat', a.center_lat, 'center_lng', a.center_lng
				) order by a.created_at), '[]'::jsonb)
				from public.search_area a
				where a.household_id = p.household_id
			)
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
			select (now() at time zone zone.name) as local
		) here
		-- The latest digest time that has passed: today's, or yesterday's
		-- before today's has come.
		cross join lateral (
			select (
				(case when here.local::time >= up.digest_time
					then here.local::date else here.local::date - 1 end
				) + up.digest_time
			) at time zone zone.name as at
		) slot
		cross join lateral (
			select greatest(
				(select max(d.created_at) from public.digest d where d.user_id = p.id),
				now() - interval '2 days'
			) as at
		) since
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', l.id, 'title', l.title, 'description', l.description,
				'address', l.address, 'area', l.area, 'lat', l.lat, 'lng', l.lng,
				'rooms', l.rooms, 'rent_sek', l.rent_sek, 'utilities_sek', l.utilities_sek,
				'balcony', l.balcony, 'garden', l.garden, 'build_year', l.build_year,
				'renovation_year', l.renovation_year, 'available_from', l.available_from,
				'first_seen_at', l.first_seen_at,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('posted_at', ls.posted_at)), '[]'::jsonb)
					from public.listing_source ls
					where ls.listing_id = l.id
				)
			) order by l.first_seen_at) as list
			from public.listing l
			where l.household_id = p.household_id
				and l.created_by is null
				and l.removed_at is null
				and not l.alerts_skipped
				and l.first_seen_at >= since.at
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
		) listings
		where p.household_id is not null
			and up.digest_mode <> 'off'
			and not up.alerts_paused
			and not exists (
				select 1 from public.digest d where d.user_id = p.id and d.slot_at >= slot.at
			)
	) recipients;
$$;

-- As in 20261221193412_vacancy_page_change_text.sql, leaving out members whose
-- alerts are paused.
create or replace function public.pending_vacancy_page_notices()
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
			'changes', changes.list
		) as recipient
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)) as list
			from public.push_subscription s
			where s.user_id = p.id
		) subs
		cross join lateral (
			select jsonb_agg(jsonb_build_object(
				'id', c.id,
				'landlord_id', l.id,
				'landlord', l.name,
				'detected_at', c.detected_at,
				'summary_sv', c.summary_sv,
				'summary_en', c.summary_en
			) order by c.detected_at, c.id) as list
			from public.vacancy_page_change c
			join public.landlord l on l.id = c.landlord_id
			where l.vacancy_url is not null
				and c.detected_at > now() - interval '2 days'
				and exists (
					select 1 from public.search_area a
					where a.household_id = p.household_id and l.id = any (a.landlords)
				)
				and not exists (
					select 1 from public.vacancy_page_notice n
					where n.change_id = c.id and n.user_id = p.id
				)
		) changes
		where p.household_id is not null
			and not up.alerts_paused
			and changes.list is not null
	) recipients;
$$;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Creates a plan with its first tasks, both or neither. `p_tasks` is an array
-- of { kind, due_on, assignee_id, home_of, notice_months }. Runs as the member, so RLS
-- and the column grants apply.
create function public.create_move_plan(p_listing uuid, p_move_in_on date, p_tasks jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
	v_plan uuid;
begin
	insert into public.move_plan (listing_id, move_in_on)
		values (p_listing, p_move_in_on)
		returning id into v_plan;
	insert into public.move_task (plan_id, kind, due_on, assignee_id, home_of, notice_months)
		select v_plan, t.kind, t.due_on, t.assignee_id, t.home_of, t.notice_months
		from jsonb_to_recordset(p_tasks) as t (
			kind text, due_on date, assignee_id uuid, home_of uuid, notice_months smallint
		);
	return v_plan;
end;
$$;

revoke all on function public.create_move_plan(uuid, date, jsonb) from public, anon;
grant execute on function public.create_move_plan(uuid, date, jsonb) to authenticated;

-- Changes the move-in date and moves the tasks with it: `p_dates` is an array
-- of { id, due_on } with the new dates. A task that is done, or whose date a
-- member changed, stays where it is, also when that happened a moment ago on
-- the other member's phone.
create function public.reschedule_move_plan(p_plan uuid, p_move_in_on date, p_dates jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
	update public.move_plan set move_in_on = p_move_in_on where id = p_plan;
	if not found then
		raise exception 'not_found' using errcode = 'P0002';
	end if;
	update public.move_task t set due_on = d.due_on
		from jsonb_to_recordset(p_dates) as d (id uuid, due_on date)
		where t.id = d.id and t.plan_id = p_plan
			and t.done_at is null and not t.due_changed and t.kind <> 'custom'
			and t.due_on is distinct from d.due_on;
end;
$$;

revoke all on function public.reschedule_move_plan(uuid, date, jsonb) from public, anon;
grant execute on function public.reschedule_move_plan(uuid, date, jsonb) to authenticated;

-- The moving-plan reminders due now, as one JSON array with an entry per
-- member who has at least one:
--   { user_id, language, preferences: { quiet_hours_start, quiet_hours_end,
--     time_zone }, subscriptions: [...],
--     tasks: [{ id, kind, title, due_on, home_of, home_name, listing_id,
--       lead_days: [...] }] }
-- A task reminds the member it belongs to, or both, 7 days and 1 day before
-- its date; giving notice, which costs a month's rent to miss, also 14 days
-- before and on the day. `lead_days` lists every one that has come and was not
-- sent yet; the server records them all. Lead times that had passed when the
-- date was set are skipped, and nothing is sent after the date. A home that is
-- no longer signed reminds no one.
create function public.pending_move_reminders()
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
				'due_on', t.due_on,
				'home_of', t.home_of,
				'home_name', (
					select coalesce(nullif(h.display_name, ''), h.email)
					from public.profile h where h.id = t.home_of
				),
				'listing_id', mp.listing_id,
				'lead_days', leads.list
			) order by t.due_on, t.id) as list
			from public.move_task t
			join public.move_plan mp on mp.id = t.plan_id
			cross join lateral (
				select jsonb_agg(lead order by lead desc) as list
				from unnest(
					case when t.kind = 'notice' then array[14, 7, 1, 0] else array[7, 1] end
				) as lead
				where local.today >= t.due_on - lead
					and t.due_on - lead > (t.due_set_at at time zone zone.name)::date
					and not exists (
						select 1 from public.move_reminder r
						where r.task_id = t.id and r.user_id = p.id
							and r.due_on = t.due_on and r.lead_days = lead
					)
			) leads
			where t.household_id = p.household_id
				and t.done_at is null
				and (t.assignee_id is null or t.assignee_id = p.id)
				and local.today <= t.due_on
				and leads.list is not null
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

revoke all on function public.pending_move_reminders() from public, anon, authenticated;
grant execute on function public.pending_move_reminders() to service_role;

-- As in 20261220560000_listing_rating.sql, plus the moving plan.
create or replace function private.detach_member(p_user_id uuid, p_household_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	delete from public.finance_profile where user_id = p_user_id;
	delete from public.housing_queue where user_id = p_user_id and household_id = p_household_id;
	delete from public.listing_rating where user_id = p_user_id and household_id = p_household_id;
	-- The plan stays with the household. What was about the leaver's own old
	-- home goes with them; the rest of their tasks belong to nobody in particular.
	delete from public.move_task
		where home_of = p_user_id and household_id = p_household_id;
	update public.move_task set assignee_id = null
		where assignee_id = p_user_id and household_id = p_household_id;
	delete from public.move_reminder where user_id = p_user_id;
	delete from public.alert a
		using public.listing l
		where a.listing_id = l.id and a.user_id = p_user_id and l.household_id = p_household_id;
	delete from public.reminder r
		using public.listing l
		where r.listing_id = l.id and r.user_id = p_user_id and l.household_id = p_household_id;
	update public.profile set
		household_id = null,
		left_household_name = (select name from public.household where id = p_household_id),
		left_household_reason = p_reason,
		left_household_at = now()
		where id = p_user_id and household_id = p_household_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.move_plan enable row level security;
alter table public.move_task enable row level security;
alter table public.move_reminder enable row level security;

revoke all on public.move_plan from anon, authenticated;
revoke all on public.move_task from anon, authenticated;
revoke all on public.move_reminder from anon, authenticated;

grant select, delete on public.move_plan to authenticated;
grant insert (listing_id, move_in_on) on public.move_plan to authenticated;
grant update (move_in_on) on public.move_plan to authenticated;

grant select, delete on public.move_task to authenticated;
grant insert (plan_id, kind, title, due_on, due_changed, assignee_id, home_of, notice_months, note)
	on public.move_task to authenticated;
grant update (title, due_on, due_changed, assignee_id, note, done_at)
	on public.move_task to authenticated;

create policy "Members can read their household's moving plans"
	on public.move_plan for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add moving plans to their household"
	on public.move_plan for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can change their household's moving plans"
	on public.move_plan for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's moving plans"
	on public.move_plan for delete to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can read their household's moving tasks"
	on public.move_task for select to authenticated
	using (household_id = (select private.current_household_id()));

create policy "Members can add moving tasks to their household"
	on public.move_task for insert to authenticated
	with check (household_id = (select private.current_household_id()));

create policy "Members can change their household's moving tasks"
	on public.move_task for update to authenticated
	using (household_id = (select private.current_household_id()))
	with check (household_id = (select private.current_household_id()));

create policy "Members can remove their household's moving tasks"
	on public.move_task for delete to authenticated
	using (household_id = (select private.current_household_id()));

-- Members can see which moving reminders they were sent.
grant select on public.move_reminder to authenticated;

create policy "Members can read their own moving reminders"
	on public.move_reminder for select to authenticated
	using (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) records what it sends.
grant select on public.move_plan, public.move_task to service_role;
grant select, insert, update, delete on public.move_reminder to service_role;

-- ---------------------------------------------------------------------------
-- Download my data
-- ---------------------------------------------------------------------------

-- Same as before (20261221225431_viewing_check.sql), plus "move_plan" (the
-- household's, with its tasks) and "move_reminder" (the user's own).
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
