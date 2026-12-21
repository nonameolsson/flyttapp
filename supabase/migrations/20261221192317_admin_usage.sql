-- Admin > Översikt: how the app is used and how close it is to external quotas
-- (issue #123). Counts only, never who did what.
--
-- api_usage counts the app's calls to OpenRouteService per UTC day, so the
-- overview can set them against the free plan's daily quotas. The server
-- adds to it with record_api_usage() (secret key); nobody else reads it
-- except through admin_usage().
--
-- Adds a table and functions only; the running app is fine with it.

create table public.api_usage (
	service text not null check (service in ('ors_matrix', 'ors_geocode')),
	day date not null,
	calls integer not null default 0 check (calls >= 0),
	primary key (service, day)
);

comment on table public.api_usage is
	'Calls to external APIs per service and UTC day (issue #123), for the admin page. Counts only.';

alter table public.api_usage enable row level security;

revoke all on public.api_usage from anon, authenticated;

-- Adds `p_calls` calls to today's count of a service. Called by the server
-- with the secret key after each request (or a run's requests).
create function public.record_api_usage(p_service text, p_calls integer default 1)
returns void
language sql
security definer
set search_path = ''
as $$
	insert into public.api_usage (service, day, calls)
	values (p_service, (now() at time zone 'utc')::date, greatest(p_calls, 0))
	on conflict (service, day)
		do update set calls = public.api_usage.calls + excluded.calls;
$$;

revoke all on function public.record_api_usage(text, integer) from public, anon, authenticated;
grant execute on function public.record_api_usage(text, integer) to service_role;

-- The overview's usage numbers:
--   signups: accounts created per week (Monday, Stockholm time), the last 8
--     weeks, oldest first, with empty weeks as 0;
--   households, active_7d, active_30d: households, and those where a member
--     signed in, changed a status, wrote a note, rated or hid a listing in
--     the last 7 and 30 days;
--   members, push_members, push_subscriptions: members, those with push on
--     at least one device, and the devices;
--   api: calls per service and UTC day for the last 7 days, newest first.
create function public.admin_usage()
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
		)
	) into result;

	return result;
end;
$$;

revoke all on function public.admin_usage() from public, anon;
grant execute on function public.admin_usage() to authenticated;
