-- Tests for bus and train travel times (spec 7.8, issue #197). Made-up
-- people and places, in a household of the test's own.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000d01', 'transit@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d01"}', false);
set role authenticated;
select public.create_household('Busshushållet');
insert into public.place (name, category, lat, lng) values ('Bussjobbet', 'work', 55.6, 14.2);
insert into public.place (name, category, lat, lng, arrive_by)
values ('Bussskolan', 'school', 55.7, 14.2, '07:45');
select test.assert(
	(select arrive_by from public.place where name = 'Bussjobbet') = '08:30'
		and (select arrive_by from public.place where name = 'Bussskolan') = '07:45',
	'a place is reached by 08:30 unless the member says otherwise'
);
update public.user_preferences set commute_mode = 'transit' where user_id = auth.uid();
select test.assert_raises(
	'select * from public.pending_transit_times()', 'permission denied',
	'members cannot call pending_transit_times()'
);
select test.assert_raises(
	$$select public.api_usage_this_month('resrobot_trip')$$, 'permission denied',
	'members cannot read the monthly count'
);
reset role;

\set transit_household '(select household_id from public.profile where id = ''00000000-0000-0000-0000-000000000d01'')'
insert into public.search_area (household_id, name, center_lat, center_lng)
values (:transit_household, 'Bussby', 55.5, 14.3);
insert into public.place (household_id, search_area_id, name, category, lat, lng, is_default, osm_id)
select household_id, id, 'Bussby', 'centre', 55.5, 14.3, true, 'center'
from public.search_area where name = 'Bussby';
insert into public.listing (household_id, address, type, lat, lng, first_seen_at) values
	(:transit_household, 'Bussgatan 1', 'apartment', 55.51, 14.31, now() - interval '2 days'),
	(:transit_household, 'Bussgatan 2', 'apartment', 55.52, 14.32, now()),
	(:transit_household, 'Bussgatan 3', 'apartment', null, null, now());

create function pg_temp.pending() returns text language sql as $$
	select coalesce(string_agg(l.address || ' > ' || p.name, ', ' order by t.n), '')
	from public.pending_transit_times(null, 1000) with ordinality
		as t (listing_id, place_id, a, b, c, d, e, n)
	join public.listing l on l.id = t.listing_id
	join public.place p on p.id = t.place_id
	where l.address like 'Bussgatan%';
$$;

select test.assert(
	(select count(*) from public.pending_transit_times(null, 1000) t
		join public.listing l on l.id = t.listing_id where l.address like 'Bussgatan%') = 4
	and pg_temp.pending() like 'Bussgatan 2 > %Bussgatan 1 > %'
	and pg_temp.pending() not like '%> Bussby%',
	'own places only, newest listings first'
);

insert into public.commute_time (listing_id, place_id, mode, minutes, changes, departures)
select l.id, p.id, 'transit', case when l.address = 'Bussgatan 2' then 48 end,
	case when l.address = 'Bussgatan 2' then 1 end, case when l.address = 'Bussgatan 2' then 2 else 0 end
from public.listing l join public.place p on p.household_id = l.household_id and not p.is_default
where l.address in ('Bussgatan 1', 'Bussgatan 2');
select test.assert(pg_temp.pending() = '', '"no trip found" is an answer too');
select test.assert(
	(select count(*) from public.pending_commute_times(:transit_household)) = 6,
	'bus times do not change what OpenRouteService is asked for'
);

set role authenticated;
select test.assert(
	(select bool_and(cardinality(minutes) = 2) and count(*) = 2 from public.commute_minutes('transit')),
	'the commute factor reads bus and train times'
);
-- A new arrival time clears that place's bus times, and only those.
reset role;
insert into public.commute_time (listing_id, place_id, mode, minutes)
select l.id, p.id, 'walking', 90 from public.listing l, public.place p
where l.address = 'Bussgatan 2' and p.name = 'Bussjobbet' and p.household_id = l.household_id;
set role authenticated;
update public.place set arrive_by = '06:45' where name = 'Bussjobbet';
reset role;
select test.assert(
	pg_temp.pending() = 'Bussgatan 2 > Bussjobbet, Bussgatan 1 > Bussjobbet'
	and (select count(*) from public.commute_time c join public.place p on p.id = c.place_id
		where p.name = 'Bussjobbet' and c.mode = 'walking') = 1,
	'a new arrival time clears the place''s bus times only'
);

-- Old times are computed again, after the missing ones.
update public.commute_time set computed_at = now() - interval '91 days'
where mode = 'transit' and listing_id = (select id from public.listing where address = 'Bussgatan 2');
select test.assert(
	pg_temp.pending() = 'Bussgatan 2 > Bussjobbet, Bussgatan 1 > Bussjobbet, Bussgatan 2 > Bussskolan',
	'times older than 90 days come last'
);

-- Hidden and removed listings wait until someone opens them.
insert into public.listing_hidden (listing_id, household_id)
select id, household_id from public.listing where address = 'Bussgatan 1';
update public.listing set removed_at = now() where address = 'Bussgatan 2';
select test.assert(pg_temp.pending() = '', 'hidden and removed listings are left out');
select test.assert(
	(select count(*) from public.pending_transit_times(
		(select id from public.listing where address = 'Bussgatan 1'))) = 1,
	'a listing asked for by id is included'
);

-- Calls are counted per month.
insert into public.api_usage (service, day, calls)
values ('resrobot_trip', (date_trunc('month', now() at time zone 'utc') - interval '1 day')::date, 500);
set role service_role;
select public.record_api_usage('resrobot_trip', 7);
select test.assert(public.api_usage_this_month('resrobot_trip') = 7, 'last month does not count');
reset role;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000d01');
set role authenticated;
select test.assert(
	public.admin_usage() -> 'api_month' @> '[{"service":"resrobot_trip","calls":7}]',
	'the overview gets the month''s calls'
);
select test.assert(
	(select bool_or(p ->> 'arrive_by' = '06:45:00')
		from jsonb_array_elements(public.export_my_data() -> 'place') as p),
	'the data download holds the arrival time'
);
reset role;
select set_config('request.jwt.claims', '', false);
