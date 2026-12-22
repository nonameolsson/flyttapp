-- Bus and train travel times with ResRobot (spec 7.8, issue #197).
--
-- A fourth travel mode, 'transit', kept in commute_time beside the others but
-- filled in on its own: ResRobot answers one home and one place per call, so
-- pending_commute_times() (OpenRouteService's matrix) still knows only
-- walking, cycling and driving, and pending_transit_times() lists what is
-- missing pair by pair, for the household's own places only. Each place has
-- the time to be there by, and each transit time also says how many changes
-- it takes and how many trips arrive in the two hours before.
--
-- Safe to apply while the current app runs: new nullable columns, a new
-- column with a default, wider checks, new functions, and one more key in
-- admin_usage()'s answer. Nothing the current app reads or writes changes.

-- ---------------------------------------------------------------------------
-- The mode, and what a transit time says besides its minutes
-- ---------------------------------------------------------------------------

alter table public.commute_time
	drop constraint commute_time_mode_check,
	add constraint commute_time_mode_check
		check (mode in ('walking', 'cycling', 'driving', 'transit')),
	add column changes smallint check (changes >= 0),
	add column departures smallint check (departures >= 0);

comment on column public.commute_time.changes is
	'Transit only: changes on the trip; null when it is quicker to walk all the way.';
comment on column public.commute_time.departures is
	'Transit only: trips that arrive in the two hours before place.arrive_by.';

alter table public.user_preferences
	drop constraint user_preferences_commute_mode_check,
	add constraint user_preferences_commute_mode_check
		check (commute_mode in ('walking', 'cycling', 'driving', 'transit'));

-- ---------------------------------------------------------------------------
-- When to be at a place
-- ---------------------------------------------------------------------------

alter table public.place
	add column arrive_by time not null default '08:30';

comment on column public.place.arrive_by is
	'Local time bus and train trips should arrive by, on an ordinary Tuesday (spec 7.8).';

grant insert (arrive_by), update (arrive_by) on public.place to authenticated;

-- As before (20261219530000), and a new arrival time clears the transit times.
create or replace function private.clear_place_commute_times()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	if (new.lat, new.lng) is distinct from (old.lat, old.lng) then
		delete from public.commute_time where place_id = new.id;
	elsif new.arrive_by is distinct from old.arrive_by then
		delete from public.commute_time where place_id = new.id and mode = 'transit';
	end if;
	return null;
end;
$$;

drop trigger place_commute_times_moved on public.place;
create trigger place_commute_times_moved
	after update of lat, lng, arrive_by on public.place
	for each row execute function private.clear_place_commute_times();

-- ---------------------------------------------------------------------------
-- What to ask ResRobot for next
-- ---------------------------------------------------------------------------

-- Pairs of listing and own place without a bus and train time, newest
-- listings first, then those whose time is older than 90 days (timetables
-- change). "No trip found" is a saved answer (null minutes), so it is not
-- asked for again before that. Listings that are removed or marked "not
-- interested" are left out unless asked for by id (the listing's own page).
create function public.pending_transit_times(
	p_listing uuid default null,
	p_limit integer default 200
)
returns table (
	listing_id uuid,
	place_id uuid,
	from_lat double precision,
	from_lng double precision,
	to_lat double precision,
	to_lng double precision,
	arrive_by time
)
language sql
stable
security definer
set search_path = ''
as $$
	select l.id, p.id, l.lat, l.lng, p.lat, p.lng, p.arrive_by
	from public.listing l
	join public.place p on p.household_id = l.household_id and not p.is_default and not p.hidden
	left join public.commute_time c
		on c.listing_id = l.id and c.place_id = p.id and c.mode = 'transit'
	where l.lat is not null and l.lng is not null
		and (c.listing_id is null or c.computed_at < now() - interval '90 days')
		and case
			when p_listing is not null then l.id = p_listing
			else l.removed_at is null
				and not exists (select 1 from public.listing_hidden h where h.listing_id = l.id)
		end
	order by (c.listing_id is not null), l.first_seen_at desc, l.id, p.created_at, p.id
	limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

revoke all on function public.pending_transit_times(uuid, integer) from public, anon, authenticated;
grant execute on function public.pending_transit_times(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Counting the calls: ResRobot's quota is per month
-- ---------------------------------------------------------------------------

alter table public.api_usage
	drop constraint api_usage_service_check,
	add constraint api_usage_service_check
		check (service in ('ors_matrix', 'ors_geocode', 'resrobot_trip'));

-- A service's calls so far this UTC month, so the server can stay within a
-- monthly quota.
create function public.api_usage_this_month(p_service text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(sum(calls), 0)::integer
	from public.api_usage
	where service = p_service
		and day >= date_trunc('month', now() at time zone 'utc')::date;
$$;

revoke all on function public.api_usage_this_month(text) from public, anon, authenticated;
grant execute on function public.api_usage_this_month(text) to service_role;

-- As before (20261221192317_admin_usage.sql), plus:
--   api_month: calls per service so far this UTC month.
create or replace function public.admin_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	result jsonb;
begin
	perform private.require_admin();

	with weeks as (
		select generate_series(
			date_trunc('week', (now() at time zone 'Europe/Stockholm')) - interval '7 weeks',
			date_trunc('week', (now() at time zone 'Europe/Stockholm')),
			interval '1 week'
		)::date as week
	),
	signups as (
		select w.week, count(u.id)::integer as count
		from weeks w
		left join auth.users u
			on date_trunc('week', u.created_at at time zone 'Europe/Stockholm')::date = w.week
		group by w.week
	),
	activity as (
		select p.household_id, u.last_sign_in_at as at
		from public.profile p
		join auth.users u on u.id = p.id
		where p.household_id is not null
		union all
		select household_id, changed_at from public.listing_status
		union all
		select household_id, created_at from public.listing_note
		union all
		select household_id, updated_at from public.listing_rating
		union all
		select household_id, hidden_at from public.listing_hidden
	),
	active as (
		select household_id, max(at) as last_at
		from activity
		where at is not null
		group by household_id
	)
	select jsonb_build_object(
		'signups', coalesce(
			(select jsonb_agg(jsonb_build_object('week', s.week, 'count', s.count) order by s.week)
				from signups s),
			'[]'::jsonb
		),
		'households', (select count(*) from public.household)::integer,
		'active_7d', (
			select count(*) from active a
			join public.household h on h.id = a.household_id
			where a.last_at >= now() - interval '7 days'
		)::integer,
		'active_30d', (
			select count(*) from active a
			join public.household h on h.id = a.household_id
			where a.last_at >= now() - interval '30 days'
		)::integer,
		'members', (select count(*) from public.profile where household_id is not null)::integer,
		'push_members', (select count(distinct user_id) from public.push_subscription)::integer,
		'push_subscriptions', (select count(*) from public.push_subscription)::integer,
		'api', coalesce(
			(select jsonb_agg(
				jsonb_build_object('service', a.service, 'day', a.day, 'calls', a.calls)
				order by a.day desc, a.service
			)
				from public.api_usage a
				where a.day > (now() at time zone 'utc')::date - 7),
			'[]'::jsonb
		),
		'api_month', coalesce(
			(select jsonb_agg(jsonb_build_object('service', t.service, 'calls', t.calls) order by t.service)
				from (
					select service, sum(calls)::integer as calls
					from public.api_usage
					where day >= date_trunc('month', now() at time zone 'utc')::date
					group by service
				) t),
			'[]'::jsonb
		)
	) into result;

	return result;
end;
$$;
