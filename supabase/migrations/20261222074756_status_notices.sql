-- Notifications when the other member changes a listing's status or books a
-- viewing (spec 7.3, 7.4).
--
-- A trigger notes each status change for the household's other member in
-- public.status_notice, a queue: a row waits there until the member is told
-- and is then deleted. The app sends shortly after the change, and the hourly
-- run sends what was held (quiet hours) or failed. The text is made in
-- TypeScript (src/lib/status-notices.ts).
--
-- Safe to apply while the current app runs: one new table, a trigger that
-- writes only to it, one new function, one preference column with a default,
-- and two checks that only widen. Until the new app is live the rows wait.

alter table public.user_preferences
	add column notify_status_changes text not null default 'all'
		check (notify_status_changes in ('all', 'important', 'off'));

comment on column public.user_preferences.notify_status_changes is
	'What the member is told of the other member''s status changes: all, important (viewings, answers and contracts) or off (spec 7.4). The app decides what is important.';

-- ---------------------------------------------------------------------------
-- The queue
-- ---------------------------------------------------------------------------

create table public.status_notice (
	-- An undone change (undo_listing_status()) takes its notice with it.
	status_id uuid not null references public.listing_status (id) on delete cascade,
	-- Who is to be told.
	user_id uuid not null references public.profile (id) on delete cascade,
	created_at timestamptz not null default clock_timestamp(),
	primary key (status_id, user_id)
);

comment on table public.status_notice is
	'Status changes a member has not been told about yet; deleted once they are (spec 7.4).';

create index status_notice_user_id_idx on public.status_notice (user_id);

create function private.queue_status_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	-- A member who changes the status has seen it: nothing older to tell them.
	delete from public.status_notice n
		using public.listing_status s
		where n.status_id = s.id
			and s.listing_id = new.listing_id
			and n.user_id = new.changed_by;

	insert into public.status_notice (status_id, user_id)
		select new.id, p.id
		from public.profile p
		join public.user_preferences up on up.user_id = p.id
		where p.household_id = new.household_id
			and p.id <> new.changed_by
			and up.notify_status_changes <> 'off';
	return null;
end;
$$;

revoke all on function private.queue_status_notice() from public;

create trigger listing_status_queue_notice
	after insert on public.listing_status
	for each row execute function private.queue_status_notice();

-- ---------------------------------------------------------------------------
-- What to send
-- ---------------------------------------------------------------------------

-- Everything the server needs to tell members, as one JSON array with an
-- entry per member:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     changes: [{ notices: [{ status_id, created_at }], listing: {...},
--                 changed_by_name, status, viewing_at,
--                 before: { status, viewing_at } }] }
-- One change per listing: its latest status, and `before`, the status as the
-- member last knew it, so a change that was taken back can be left out. A
-- listing waits until its newest change is 15 seconds old, longer than the
-- app offers Undo, and a viewing without a time for 3 minutes: the time is
-- often filled in just after, and is then told with it. Hidden listings are left out, and after three days a
-- change is no longer news. `p_listing` limits it to one listing.
create function public.pending_status_notices(p_listing uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	with waiting as (
		select n.user_id, s.listing_id,
			jsonb_agg(
				jsonb_build_object('status_id', n.status_id, 'created_at', n.created_at)
				order by s.changed_at
			) as notices,
			min(s.changed_at) as first_change,
			max(n.created_at) as last_queued
		from public.status_notice n
		join public.listing_status s on s.id = n.status_id
		where n.created_at > now() - interval '3 days'
			and (p_listing is null or s.listing_id = p_listing)
		group by n.user_id, s.listing_id
		having max(n.created_at) <= now() - interval '15 seconds'
	)
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone,
			'notify_status_changes', up.notify_status_changes
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth
			)), '[]'::jsonb)
			from public.push_subscription d
			where d.user_id = p.id
		),
		'changes', changes.list
	)), '[]'::jsonb)
	from public.profile p
	join public.user_preferences up on up.user_id = p.id
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'notices', w.notices,
			'listing', jsonb_build_object(
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms
			),
			'changed_by_name', who.display_name,
			'status', latest.status,
			'viewing_at', latest.viewing_at,
			'before', jsonb_build_object(
				'status', coalesce(earlier.status, 'new'),
				'viewing_at', earlier.viewing_at
			)
		) order by latest.changed_at) as list
		from waiting w
		join public.listing l on l.id = w.listing_id and l.household_id = p.household_id
		cross join lateral (
			select s.status, s.viewing_at, s.changed_by, s.changed_at
			from public.listing_status s
			where s.listing_id = w.listing_id
			order by s.changed_at desc
			limit 1
		) latest
		left join lateral (
			select s.status, s.viewing_at
			from public.listing_status s
			where s.listing_id = w.listing_id and s.changed_at < w.first_change
			order by s.changed_at desc
			limit 1
		) earlier on true
		left join public.profile who on who.id = latest.changed_by
		where w.user_id = p.id
			and (
				latest.status <> 'viewing_booked'
				or latest.viewing_at is not null
				or w.last_queued <= now() - interval '3 minutes'
			)
			and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
	) changes
	where changes.list is not null;
$$;

revoke all on function public.pending_status_notices(uuid) from public, anon, authenticated;
grant execute on function public.pending_status_notices(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The in-app list and the hourly run's log
-- ---------------------------------------------------------------------------

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change'
		)
	);

alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'alerts', 'digests', 'reminders', 'queue_reminders',
		'move_reminders', 'vacancy_pages', 'status_notices', 'prune_notifications',
		'viewing_photos', 'summaries', 'surroundings'
	));

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

-- Only the server reads and clears the queue; it holds ids for minutes, so it
-- is not part of export_my_data() (what was sent is, in notification).
alter table public.status_notice enable row level security;

revoke all on public.status_notice from anon, authenticated;
grant select, insert, update, delete on public.status_notice to service_role;
