-- The last day to answer an offer (spec 7.3, 7.7; issue #270).
--
-- A status "offered" can carry the day the landlord wants an answer by. Both
-- members are reminded before the end of that day, and hear when the other one
-- sets or moves it. The day is in the member's data download with the rest of
-- the status history.
--
-- Safe to apply while the current app runs: one nullable column, two checks
-- that only widen, and two functions that answer as before plus `answer_by`.
-- The running app sets no day, so nothing it reads changes.

alter table public.listing_status
	-- A day, not a time, and only on an offer.
	add column answer_by date,
	add constraint listing_status_answer_by_check
		check (answer_by is null or status = 'offered');

comment on column public.listing_status.answer_by is
	'The last day to answer the offer, for "offered" (spec 7.3).';

grant insert (answer_by) on public.listing_status to authenticated;

alter table public.reminder
	drop constraint reminder_kind_check,
	add constraint reminder_kind_check
		check (kind in ('deadline', 'viewing', 'saved', 'removed', 'answer'));

alter table public.notification
	drop constraint notification_kind_check,
	add constraint notification_kind_check check (
		kind in (
			'alert', 'alert_summary', 'deadline', 'viewing', 'saved', 'removed',
			'reminder_summary', 'queue', 'member_left', 'vacancy_page', 'digest',
			'household_changed', 'move', 'status_change', 'listing_change', 'note',
			'answer'
		)
	);

-- Same as before (20261219490000_in_app_alerts.sql), plus `answer_by`, and
-- offers with a day to answer by also when the source has removed the home.
-- `removed_at` is given only while it is news, as only such homes came before.
create or replace function public.pending_reminders()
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
			'subscriptions', coalesce(subs.list, '[]'::jsonb),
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
				'removed_at', case when l.removed_at >= now() - interval '3 days' then l.removed_at end,
				'status', st.status, 'status_at', st.changed_at, 'viewing_at', st.viewing_at,
				'answer_by', st.answer_by,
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
				select s.status, s.changed_at, s.viewing_at, s.answer_by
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
					-- An offer is often made after the source has taken the ad down.
					-- A day kept: in a member's time zone it may not have ended yet.
					or (st.status = 'offered' and st.answer_by >= current_date - 1)
				)
		) listings
		where p.household_id is not null
			and listings.list is not null
	) recipients;
$$;

-- Same as before (20261222074756_status_notices.sql), plus `answer_by`.
create or replace function public.pending_status_notices(p_listing uuid default null)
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
			'answer_by', latest.answer_by,
			'before', jsonb_build_object(
				'status', coalesce(earlier.status, 'new'),
				'viewing_at', earlier.viewing_at,
				'answer_by', earlier.answer_by
			)
		) order by latest.changed_at) as list
		from waiting w
		join public.listing l on l.id = w.listing_id and l.household_id = p.household_id
		cross join lateral (
			select s.status, s.viewing_at, s.answer_by, s.changed_by, s.changed_at
			from public.listing_status s
			where s.listing_id = w.listing_id
			order by s.changed_at desc
			limit 1
		) latest
		left join lateral (
			select s.status, s.viewing_at, s.answer_by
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
