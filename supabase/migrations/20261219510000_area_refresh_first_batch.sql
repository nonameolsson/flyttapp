-- Fetch only what is new when a household changes its search areas, and
-- keep that first batch quiet (spec 5, 7.10).
--
-- POST /api/refresh-areas ran every source for every area of the household,
-- so each change fetched the unchanged areas again, and the listings a new
-- area brought were pushed as alerts at the next hourly run, often dozens at
-- once. Now:
--
-- * public.source_fetch keeps the listings each source returned for each
--   key (an area's Qasa area, town name or landlord) at its last fetch. The
--   hourly run writes it; a refresh reuses a key fetched since the last
--   hourly run instead of asking the source again, so only a new area's key
--   is fetched. The household still receives every area's listings, so
--   listings of a removed area are marked removed as before.
-- * listing.alerts_skipped marks listings first seen in such a refresh, and
--   pending_alerts() leaves them out: they show in the feed, but alert no one.
--
-- Safe to apply while the current app runs: it adds a table and a column
-- with a default that the current app does not use, and pending_alerts()
-- returns the same shape (it only leaves out listings marked skipped, and
-- none are until the new app marks them).

create table public.source_fetch (
	source text not null,
	key text not null,
	fetched_at timestamptz not null default now(),
	-- The normalized listings, as ingest_listings() takes them.
	listings jsonb not null,
	primary key (source, key)
);

comment on table public.source_fetch is
	'What each listing source returned for each key at its last fetch, reused by area refreshes (spec 7.10).';

-- Only the server's fetch reads and writes it; members never see it.
alter table public.source_fetch enable row level security;
revoke all on public.source_fetch from public, anon, authenticated;
grant select, insert, update, delete on public.source_fetch to service_role;

alter table public.listing add column alerts_skipped boolean not null default false;

comment on column public.listing.alerts_skipped is
	'First seen when the household''s search areas changed; shown in the feed but never alerted (spec 7.4, 7.10).';

-- Marks the listings the household's current area refresh brought in: those
-- first seen since the refresh was claimed (claim_area_refresh() stamps
-- areas_fetched_at). Answers how many were marked.
create function public.skip_area_refresh_alerts(p_household uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_count integer;
begin
	update public.listing l set alerts_skipped = true
	from public.household h
	where h.id = p_household
		and l.household_id = h.id
		and l.created_by is null
		and not l.alerts_skipped
		and h.areas_fetched_at is not null
		and l.first_seen_at >= h.areas_fetched_at;
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

revoke all on function public.skip_area_refresh_alerts(uuid) from public, anon, authenticated;
grant execute on function public.skip_area_refresh_alerts(uuid) to service_role;

-- As in 20261219490000_in_app_alerts.sql, leaving out skipped listings.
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
