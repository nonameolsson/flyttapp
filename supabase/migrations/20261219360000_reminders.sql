-- Reminders for saved listings and booked viewings (spec 7.7).
--
-- After every hourly fetch the server calls public.pending_reminders() with
-- the secret key. It returns, per member with notifications on, the
-- household's listings that may need a reminder: saved listings (with or
-- without a last application day), booked viewings, and saved or applied
-- listings the source has removed. Which reminder is due, and when, is worked
-- out in TypeScript (src/lib/reminders.ts) from the member's own settings,
-- time zone and quiet hours. Every reminder sent is recorded in
-- public.reminder, so each goes out at most once.
--
-- Safe to apply while the current app runs: one new table, one new
-- function, and wider checks on two existing user_preferences columns (the
-- current values all pass them).

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

-- 0 days turns the "still only saved" reminder off.
alter table public.user_preferences
	drop constraint user_preferences_reminder_saved_days_check,
	add constraint user_preferences_reminder_saved_days_check
		check (reminder_saved_days between 0 and 60),
	-- Hours before a last application day or a viewing; empty turns them off.
	add constraint user_preferences_reminder_hours_before_check
		check (
			cardinality(reminder_hours_before) <= 8
			and 1 <= all (reminder_hours_before)
			and 168 >= all (reminder_hours_before)
		);

comment on column public.user_preferences.reminder_hours_before is
	'Hours before a last application day or a booked viewing to send a reminder; empty means none (spec 7.7).';
comment on column public.user_preferences.reminder_saved_days is
	'Days a listing without a last application day may stay only saved before a reminder; 0 means never (spec 7.7).';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.reminder (
	id uuid primary key default gen_random_uuid(),
	listing_id uuid not null references public.listing (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	-- deadline: before the last application day; viewing: before a booked
	-- viewing; saved: saved for a while with no known last day; removed: the
	-- source no longer lists a listing the household saved or applied to.
	kind text not null check (kind in ('deadline', 'viewing', 'saved', 'removed')),
	-- What the reminder is about: the end of the last application day, the
	-- viewing, when the listing was saved, or when it was removed. A new
	-- viewing time or last day gets reminders of its own.
	target_at timestamptz not null,
	-- How long before the target (deadline, viewing) or after it (saved) the
	-- reminder was due, in hours; 0 for removed.
	lead_hours smallint not null check (lead_hours between 0 and 1440),
	created_at timestamptz not null default now(),
	-- Null while the reminder is being sent.
	sent_at timestamptz,
	unique (listing_id, user_id, kind, target_at, lead_hours)
);

comment on table public.reminder is
	'Reminders sent to a member about a listing; each at most once (spec 7.7).';

create index reminder_user_id_idx on public.reminder (user_id);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Everything the server needs to send reminders, as one JSON array with an
-- entry per member who has notifications on and listings to consider:
--   { user_id, language, preferences: {...}, subscriptions: [...],
--     listings: [{ id, title, address, area, rent_sek, rooms, closes_at,
--                  removed_at, status, status_at, viewing_at, sent: [...] }] }
-- A listing is considered when it is not marked "not interested" and its
-- current status is saved (a last day may come up, or it has waited long),
-- viewing booked (a viewing may come up), or saved, applied, viewing booked
-- or offered and the source removed it in the last three days.
create function public.pending_reminders()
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
				'time_zone', up.time_zone,
				'reminder_hours_before', up.reminder_hours_before,
				'reminder_saved_days', up.reminder_saved_days
			),
			'subscriptions', subs.list,
			'listings', listings.list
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
				'id', l.id, 'title', l.title, 'address', l.address, 'area', l.area,
				'rent_sek', l.rent_sek, 'rooms', l.rooms, 'closes_at', l.closes_at,
				'removed_at', l.removed_at,
				'status', st.status, 'status_at', st.changed_at, 'viewing_at', st.viewing_at,
				'sent', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'kind', r.kind, 'target_at', r.target_at, 'lead_hours', r.lead_hours
					)), '[]'::jsonb)
					from public.reminder r
					where r.listing_id = l.id and r.user_id = p.id
				)
			) order by l.id) as list
			from public.listing l
			cross join lateral (
				select s.status, s.changed_at, s.viewing_at
				from public.listing_status s
				where s.listing_id = l.id
				order by s.changed_at desc
				limit 1
			) st
			where l.household_id = p.household_id
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and (
					(l.removed_at is null and st.status in ('saved', 'viewing_booked'))
					or (
						l.removed_at >= now() - interval '3 days'
						and st.status in ('saved', 'applied', 'viewing_booked', 'offered')
					)
				)
		) listings
		where p.household_id is not null
			and subs.list is not null
			and listings.list is not null
	) recipients;
$$;

revoke all on function public.pending_reminders() from public, anon, authenticated;
grant execute on function public.pending_reminders() to service_role;

-- ---------------------------------------------------------------------------
-- Row-level security and grants
-- ---------------------------------------------------------------------------

alter table public.reminder enable row level security;

revoke all on public.reminder from anon, authenticated;

-- Members can see which reminders they were sent.
grant select on public.reminder to authenticated;

create policy "Members can read their own reminders"
	on public.reminder for select to authenticated
	using (user_id = (select auth.uid()));

-- The fetch endpoint (secret key) records the reminders it sends.
grant select, insert, update, delete on public.reminder to service_role;
