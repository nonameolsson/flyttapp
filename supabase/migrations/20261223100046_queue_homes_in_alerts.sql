-- Alerts and the digest score listings, and a home let by queue time is scored
-- without freshness (issue #269, spec 6). Which homes those are depends on the
-- sources, so both functions now name them. Otherwise they are as they were
-- after 20261223100044_second_hand_wish.sql.
--
-- Safe to apply while the current app runs: one more key in each listing's
-- sources, which the old app ignores.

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
				'contract_type', l.contract_type, 'available_to', l.available_to,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('source', ls.source, 'posted_at', ls.posted_at)), '[]'::jsonb)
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
				'contract_type', l.contract_type, 'available_to', l.available_to,
				'sources', (
					select coalesce(jsonb_agg(jsonb_build_object('source', ls.source, 'posted_at', ls.posted_at)), '[]'::jsonb)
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
