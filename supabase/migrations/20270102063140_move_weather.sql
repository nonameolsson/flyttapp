-- The weather for the hours of the move (spec 7.19, 7.4, issue #457).
--
-- SMHI's forecast is kept once per town, shared by everybody who moves there, and asked for
-- by the hourly run only for moves within ten days. SMHI gets a town's position, never an
-- address. What a friend sees comes with the part (private.move_part_payload()): the whole
-- day's hours, so that a time the household hides is not given away by them.
--
-- Safe while the current app runs: it adds tables, functions and a field that the app
-- already deployed does not read.

-- ---------------------------------------------------------------------------
-- Forecasts
-- ---------------------------------------------------------------------------

create table public.town_forecast (
	town_id integer primary key references public.town (id) on delete cascade,
	-- When SMHI made it; null until an answer has come.
	made_at timestamptz,
	-- [{"from", "to", "temp", "chance", "frozen", "gust"}], src/lib/server/forecasts.ts.
	hours jsonb check (hours is null or jsonb_typeof(hours) = 'array'),
	fetched_at timestamptz,
	-- When SMHI was last asked, so that a failed question is not repeated at once.
	attempted_at timestamptz not null default now(),
	constraint town_forecast_fetched check (
		(hours is null) = (fetched_at is null) and (hours is null) = (made_at is null)
	)
);

comment on table public.town_forecast is
	'SMHI''s forecast for towns where somebody moves within ten days (spec 7.19), CC BY 4.0. Says nothing about who. Server only.';

alter table public.town_forecast enable row level security;
revoke all on public.town_forecast from anon, authenticated;
grant select, insert, update, delete on public.town_forecast to service_role;

-- The town a part of the move is in, as the list of towns has it. A trip has the weather where
-- it starts. Of several with the same name: the one in the new home's municipality, or county,
-- else the largest. Null when nobody has written a town, or one that is not on the list.
create function private.part_town(p public.move_part)
returns public.town
language sql
stable
security definer
set search_path = ''
as $$
	select t
	from (
		select case when p.kind = 'trip' then (
			select o.town from public.move_part o
			where o.plan_id = p.plan_id and o.kind = 'out'
			order by (o.town is null), o.day, o.starts_at nulls last, o.created_at, o.id limit 1
		) else p.town end as name
	) written
	join public.town t
		on private.fold_town_name(t.name) = private.fold_town_name(btrim(split_part(written.name, ',', 1)))
	left join public.move_plan mp on mp.id = p.plan_id
	left join public.listing l on l.id = mp.listing_id
	order by
		coalesce(t.municipality = l.municipality, false) desc,
		coalesce(t.county = (
			select h.county from public.town h where h.municipality = l.municipality limit 1
		), false) desc,
		t.population desc, t.id
	limit 1;
$$;

revoke all on function private.part_town(public.move_part) from public;

-- The forecast for a part's day: its town, when it was made, and the stretches of time that
-- touch the day, in hours from its midnight. Null when there is none, or only an old one.
create function private.part_forecast(p public.move_part)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		-- The municipality too, when the name alone could be another place.
		'town', t.name || case when exists (
			select 1 from public.town o
			where private.fold_town_name(o.name) = private.fold_town_name(t.name) and o.id <> t.id
		) and t.municipality <> t.name then ' (' || t.municipality || ')' else '' end,
		'made_at', f.made_at,
		'hours', hours.list
	)
	from private.part_town(p) t
	join public.town_forecast f on f.town_id = t.id
	cross join lateral (select p.day::timestamp at time zone 'Europe/Stockholm' as midnight) local
	cross join lateral (
		select jsonb_agg(h || jsonb_build_object(
			-- As the clock says, also on a day when it is put forward or back.
			'from', round(extract(epoch from (h ->> 'from')::timestamptz at time zone 'Europe/Stockholm' - p.day::timestamp) / 3600, 2),
			'to', round(extract(epoch from (h ->> 'to')::timestamptz at time zone 'Europe/Stockholm' - p.day::timestamp) / 3600, 2)
		) order by (h ->> 'from')::timestamptz) as list
		from jsonb_array_elements(f.hours) h
		where (h ->> 'to')::timestamptz > local.midnight
			and (h ->> 'from')::timestamptz < (p.day + 1)::timestamp at time zone 'Europe/Stockholm'
	) hours
	where hours.list is not null
		and p.day >= (now() at time zone 'Europe/Stockholm')::date
		and f.made_at > now() - interval '24 hours';
$$;

revoke all on function private.part_forecast(public.move_part) from public;

-- The towns to ask SMHI about: where a signed move has a part within ten days. Every third
-- hour, and each hour when it is today or tomorrow. The run is hourly, so a little less.
create function public.pending_forecasts()
returns table (town_id integer, lat double precision, lng double precision)
language sql
stable
security definer
set search_path = ''
as $$
	select t.id, t.lat, t.lng
	from public.move_plan mp
	join public.move_part p on p.plan_id = mp.id
	cross join lateral (select (now() at time zone 'Europe/Stockholm')::date as today) local
	cross join lateral private.part_town(p) t
	left join public.town_forecast f on f.town_id = t.id
	where p.day between local.today and local.today + 9
		and t.id is not null
		and (
			select st.status from public.listing_status st
			where st.listing_id = mp.listing_id
			order by st.changed_at desc, st.id desc
			limit 1
		) = 'signed'
	group by t.id, t.lat, t.lng, local.today, f.fetched_at, f.attempted_at
	having f.attempted_at is null or (
		f.attempted_at < now() - interval '50 minutes'
		and coalesce(f.fetched_at, '-infinity') < now() - case
			when min(p.day) <= local.today + 1 then interval '50 minutes'
			else interval '170 minutes' end
	)
	order by min(p.day), t.id
	limit 50;
$$;

revoke all on function public.pending_forecasts() from public, anon, authenticated;
grant execute on function public.pending_forecasts() to service_role;

-- The forecast of each part of the household's own move: {"<part>": {...}}.
create function public.move_forecasts(p_listing_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_object_agg(p.id, f.forecast), '{}')
	from public.move_plan mp
	join public.move_part p on p.plan_id = mp.id
	cross join lateral (select private.part_forecast(p) as forecast) f
	where mp.listing_id = p_listing_id and mp.household_id = private.current_household_id()
		and f.forecast is not null;
$$;

revoke all on function public.move_forecasts(uuid) from public, anon;
grant execute on function public.move_forecasts(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- What friends see
-- ---------------------------------------------------------------------------

create or replace function private.move_part_payload(p public.move_part, p_on date, p_coming boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select jsonb_build_object(
		'id', p.id,
		'kind', p.kind,
		'name', btrim(p.name),
		'day', p.day,
		'starts_at', case when times.show then to_char(p.starts_at, 'HH24:MI') end,
		'ends_at', case when times.show then to_char(p.ends_at, 'HH24:MI') end,
		-- Only when there is a time that does not show yet.
		'times_from', case when p.starts_at is not null and not times.show then times.day end,
		-- There is one, and it never will: they get it from who asked them.
		'time_unsaid', p.starts_at is not null and times.day is null,
		'town', btrim(p.town),
		'floor', p.floor,
		'lift', p.lift,
		'needed', p.needed,
		-- A trip has two: where it starts and where it ends.
		'addresses', case when addresses.show then coalesce(places.list, '[]') else '[]' end,
		-- Only when there is an address that this reader will see, or would if they came.
		'addresses_from', case
			when places.list is not null and not addresses.show and addresses.day > p_on
			then addresses.day end,
		'addresses_if_coming',
			places.list is not null and not addresses.show and addresses.day is not null
				and not addresses.reader,
		-- Of the whole day, as if no time were known.
		'forecast', private.part_forecast(p)
	) || case when p.kind = 'trip' then jsonb_build_object(
		'from', btrim(route_out.town), 'to', btrim(route_in.town)
	) else '{}' end
	from (select
			coalesce((select i.show_times from public.move_invite i where i.plan_id = p.plan_id), 'now') as times,
			coalesce((select i.show_addresses from public.move_invite i where i.plan_id = p.plan_id), '7') as addresses,
			coalesce((select i.addresses_to from public.move_invite i where i.plan_id = p.plan_id), 'coming') as addresses_to
		) choice
	cross join lateral (
		select f.day, coalesce(f.day <= p_on, false) as show
		from (select private.shown_from(choice.times, p.plan_id, p.day) as day) f
	) times
	cross join lateral (
		select f.day, r.reader, coalesce(f.day <= p_on, false) and r.reader as show
		from (select private.shown_from(choice.addresses, p.plan_id, p.day) as day) f
		cross join (select p_coming or choice.addresses_to = 'everyone' as reader) r
	) addresses
	left join lateral (
		select o.town, o.street, o.parking from public.move_part o
		where p.kind = 'trip' and o.plan_id = p.plan_id and o.kind = 'out'
		order by (o.town is null), o.day, o.starts_at nulls last, o.created_at, o.id limit 1
	) route_out on true
	left join lateral (
		select o.town, o.street, o.parking from public.move_part o
		where p.kind = 'trip' and o.plan_id = p.plan_id and o.kind = 'in'
		order by (o.town is null), o.day, o.starts_at nulls last, o.created_at, o.id limit 1
	) route_in on true
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'street', btrim(x.street), 'town', btrim(x.town), 'parking', btrim(x.parking)
		) order by x.at) as list
		from (values
			(1, case when p.kind = 'trip' then route_out.street else p.street end,
				case when p.kind = 'trip' then route_out.town else p.town end,
				case when p.kind = 'trip' then route_out.parking else p.parking end),
			(2, route_in.street, route_in.town, route_in.parking)
		) as x (at, street, town, parking)
		where x.street is not null
	) places;
$$;

-- ---------------------------------------------------------------------------
-- The notice two days before
-- ---------------------------------------------------------------------------

-- The first day of the move that each member was last told the weather for.
create table public.move_weather_notice (
	plan_id uuid not null references public.move_plan (id) on delete cascade,
	user_id uuid not null references public.profile (id) on delete cascade,
	day date not null,
	primary key (plan_id, user_id)
);

comment on table public.move_weather_notice is
	'Which members have been told, two days before, that the weather may be bad (spec 7.19). Server only.';

create index move_weather_notice_user_id_idx on public.move_weather_notice (user_id);
alter table public.move_weather_notice enable row level security;
revoke all on public.move_weather_notice from anon, authenticated;
grant select, insert, update, delete on public.move_weather_notice to service_role;

-- One entry per member whose move begins in two days, from five in the afternoon until five
-- the day after, when the notice of the evening before takes over. With the forecast of that
-- day's parts and those just after: the app decides whether there is anything to say
-- (src/lib/forecast.ts). Who has been told is not told again about the next day of it.
create function public.pending_move_weather(p_now timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(jsonb_agg(jsonb_build_object(
		'user_id', p.id,
		'language', p.language,
		'preferences', jsonb_build_object(
			'quiet_hours_start', up.quiet_hours_start,
			'quiet_hours_end', up.quiet_hours_end,
			'time_zone', up.time_zone
		),
		'subscriptions', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
			)), '[]')
			from public.push_subscription s where s.user_id = p.id
		),
		'plan_id', mp.id,
		'listing_id', mp.listing_id,
		'told', n.day,
		'day', local.due,
		-- Friends can be written to: some come, and the invite has a link that works.
		'friends', exists (
			select 1 from public.move_invite i
			join public.helper_link l on l.plan_id = i.plan_id
			where i.plan_id = mp.id and i.open and l.revoked_at is null and l.expires_at > now()
		) and exists (
			select 1 from public.move_part pt
			-- A yes is for its day.
			join public.move_helper_part hp on hp.part_id = pt.id and hp.day = pt.day
			where pt.plan_id = mp.id and pt.day between local.due and local.due + 2
		),
		'parts', parts.list
	) order by p.id), '[]')
	from public.move_plan mp
	join public.profile p on p.household_id = mp.household_id
	join public.user_preferences up on up.user_id = p.id
	left join public.move_weather_notice n on n.plan_id = mp.id and n.user_id = p.id
	cross join lateral (
		select (clock.at)::date + case when (clock.at)::time >= '17:00' then 2 else 1 end as due
		from (select p_now at time zone 'Europe/Stockholm' as at) clock
	) local
	cross join lateral (
		select jsonb_agg(jsonb_build_object(
			'kind', pt.kind, 'name', btrim(pt.name), 'day', pt.day,
			'starts_at', to_char(pt.starts_at, 'HH24:MI'), 'ends_at', to_char(pt.ends_at, 'HH24:MI'),
			'forecast', f.forecast
		) order by pt.day, pt.starts_at nulls last, pt.created_at, pt.id) as list
		from public.move_part pt
		cross join lateral (select private.part_forecast(pt) as forecast) f
		where pt.plan_id = mp.id and pt.day between local.due and local.due + 2
			and f.forecast is not null
	) parts
	where parts.list is not null
		and exists (
			select 1 from public.move_part pt where pt.plan_id = mp.id and pt.day = local.due
		)
		and (n.day is null or n.day not between local.due - 2 and local.due)
		and (
			select st.status from public.listing_status st
			where st.listing_id = mp.listing_id
			order by st.changed_at desc, st.id desc
			limit 1
		) = 'signed';
$$;

revoke all on function public.pending_move_weather(timestamptz) from public, anon, authenticated;
grant execute on function public.pending_move_weather(timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- The stage of the hourly run that asks SMHI
-- ---------------------------------------------------------------------------

alter table public.job_run
	drop constraint job_run_stage_check,
	add constraint job_run_stage_check check (stage in (
		'places', 'conditions', 'warning_signs', 'alerts', 'digests', 'reminders',
		'listing_changes', 'queue_reminders', 'move_reminders', 'vacancy_pages',
		'status_notices', 'prune_notifications', 'viewing_photos', 'plan_readings', 'summaries',
		'surroundings',
		'helper_answers',
		'forecasts'
	));
