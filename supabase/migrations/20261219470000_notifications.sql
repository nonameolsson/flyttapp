-- In-app notifications (spec 7.4, 7.7): every push the hourly run delivers
-- (alerts for new listings and reminders) is also kept here, so a member can
-- read it again in the app after dismissing the push. Rows hold the text as
-- it was sent, in the member's language at the time.
--
-- Safe to apply while the current app runs: one new table, nothing else
-- changes. The current app simply does not write to it yet.

create table public.notification (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null references public.profile (id) on delete cascade,
	-- alert: a new listing above the member's threshold; alert_summary: one
	-- notification for several new listings; deadline, viewing, saved,
	-- removed: the reminder kinds (public.reminder); reminder_summary: one
	-- notification for several reminders.
	kind text not null check (
		kind in ('alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed', 'reminder_summary')
	),
	-- The listing it is about; null for a summary.
	listing_id uuid references public.listing (id) on delete cascade,
	title text not null check (char_length(title) between 1 and 200),
	body text not null check (char_length(body) <= 1000),
	-- A path inside the app, never another site.
	url text not null check (url like '/%' and url not like '//%' and char_length(url) <= 2000),
	created_at timestamptz not null default now(),
	-- Null until the member has seen it in the app.
	read_at timestamptz
);

comment on table public.notification is
	'Notifications sent to a member (alerts and reminders), readable in the app (spec 7.4, 7.7).';

create index notification_user_created_idx on public.notification (user_id, created_at desc);
create index notification_unread_idx on public.notification (user_id) where read_at is null;
create index notification_listing_id_idx on public.notification (listing_id);

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.notification enable row level security;

revoke all on public.notification from anon, authenticated;

-- Members read their own notifications and mark them read; nothing else.
grant select on public.notification to authenticated;
grant update (read_at) on public.notification to authenticated;

create policy "Members can read their own notifications"
	on public.notification for select to authenticated
	using (user_id = (select auth.uid()));

create policy "Members can mark their own notifications read"
	on public.notification for update to authenticated
	using (user_id = (select auth.uid()))
	with check (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) records what it sends and prunes old rows.
grant select, insert, delete on public.notification to service_role;
