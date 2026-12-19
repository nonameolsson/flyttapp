-- Alerts and reminders for members without push (spec 7.4, 7.7). Until now
-- pending_alerts() and pending_reminders() left out members with no push
-- subscription, so a member who never turned push on had an empty list under
-- Notiser. Both functions now return every member with a household; the
-- server records their alerts and reminders in public.notification without
-- sending a push (src/lib/server/alerts.ts, reminders.ts).
--
-- "Notifications on" for a member without a subscription starts when their
-- account was created (at most 3 days back, as for everyone). A member who
-- turns push on later is measured from their first subscription as before,
-- and what is already in their list has an `alert` row, so it is not pushed.
--
-- Safe to apply while the current app runs: only function bodies change and
-- one nullable column is added. The old server code receives `subscriptions`
-- as [] for members without push and does nothing for them (its delivery
-- fails, so it releases the claim), as before.

alter table public.alert_run add column recorded integer;

comment on column public.alert_run.recorded is
	'Listings kept in the in-app list only, for members without push turned on.';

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
				and l.first_seen_at >= greatest(now() - interval '3 days', coalesce(subs.since, p.created_at))
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
				and not exists (
					select 1 from public.alert a where a.listing_id = l.id and a.user_id = p.id
				)
		) listings
		where p.household_id is not null
			and listings.list is not null
	) recipients;
$$;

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
			and listings.list is not null
	) recipients;
$$;
