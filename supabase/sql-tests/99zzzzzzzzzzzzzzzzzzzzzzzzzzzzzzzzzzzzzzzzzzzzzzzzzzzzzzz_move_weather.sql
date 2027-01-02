-- Tests for the weather of the move (spec 7.19, issue #457). Mia and Max share a household,
-- Ulla has her own. Everything is made up; the towns are ones that nobody has.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4570a01', 'mia.weather@example.com'),
	('00000000-0000-0000-0000-0000e4570a02', 'max.weather@example.com'),
	('00000000-0000-0000-0000-0000e4570a03', 'ulla.weather@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4570c01', 'Miahemmet'),
	('00000000-0000-0000-0000-0000e4570c02', 'Ullahemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4570c01'
	where id in ('00000000-0000-0000-0000-0000e4570a01', '00000000-0000-0000-0000-0000e4570a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4570c02'
	where id = '00000000-0000-0000-0000-0000e4570a03';
insert into public.town (id, name, municipality, county, lat, lng, population) values
	(990001, 'Exempelvädret', 'Exempelkommun', 'Exempellän', 56.1, 14.1, 50),
	(990002, 'Exempelvädret', 'Storkommun', 'Annat län', 60.1, 16.1, 5000),
	(990003, 'Provvädret', 'Storkommun', 'Annat län', 60.2, 16.2, 100);
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4570b01', '00000000-0000-0000-0000-0000e4570c01', 'Exempelgatan 2', 'apartment');
update public.listing set municipality = 'Exempelkommun' where id = '00000000-0000-0000-0000-0000e4570b01';
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4570d01', '00000000-0000-0000-0000-0000e4570c01',
		'00000000-0000-0000-0000-0000e4570b01', current_date + 5);

create function pg_temp.today() returns date language sql as $$
	select (now() at time zone 'Europe/Stockholm')::date;
$$;
create function pg_temp.at(p_days integer, p_clock text) returns timestamptz language sql as $$
	select (pg_temp.today() + p_days + p_clock::time) at time zone 'Europe/Stockholm';
$$;
create function pg_temp.told(p_days integer, p_clock text) returns jsonb language sql as $$
	select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(public.pending_move_weather(pg_temp.at(p_days, p_clock))) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4570d01';
$$;
create function pg_temp.asked() returns integer[] language sql as $$
	select coalesce(array_agg(town_id order by town_id), '{}') from public.pending_forecasts() where town_id >= 990000;
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4570a01"}', false);
set role authenticated;
insert into public.move_part (plan_id, kind, day, starts_at, ends_at, town) values
	('00000000-0000-0000-0000-0000e4570d01', 'out', pg_temp.today() + 5, '09:00', '12:00', 'exempelvadret, centrum'),
	('00000000-0000-0000-0000-0000e4570d01', 'trip', pg_temp.today() + 5, '12:00', null, null),
	('00000000-0000-0000-0000-0000e4570d01', 'in', pg_temp.today() + 6, '10:00', null, 'Provvädret'),
	('00000000-0000-0000-0000-0000e4570d01', 'clean', pg_temp.today() + 10, null, null, 'Provvädret');
select id as out_id from public.move_part where kind = 'out' and plan_id = '00000000-0000-0000-0000-0000e4570d01' \gset
select id as trip_id from public.move_part where kind = 'trip' and plan_id = '00000000-0000-0000-0000-0000e4570d01' \gset
select id as in_id from public.move_part where kind = 'in' and plan_id = '00000000-0000-0000-0000-0000e4570d01' \gset
select test.assert_raises('select * from public.town_forecast', 'permission denied', 'members do not read the forecasts table');
select test.assert_raises('select * from public.move_weather_notice', 'permission denied', 'nor who has been told');
select test.assert_raises('select public.pending_move_weather()', 'permission denied', 'nor who is to be told');
select test.assert_raises('select * from public.pending_forecasts()', 'permission denied', 'nor what is asked');
select test.assert(public.move_forecasts('00000000-0000-0000-0000-0000e4570b01') = '{}', 'no forecast before SMHI has answered');
reset role;

-- What is asked, and how often
set role service_role;
select test.assert(pg_temp.asked() = '{}', 'nothing is asked for a home that is not signed');
reset role;
insert into public.listing_status (listing_id, household_id, status) values
	('00000000-0000-0000-0000-0000e4570b01', '00000000-0000-0000-0000-0000e4570c01', 'signed');
set role service_role;
select test.assert(pg_temp.asked() = '{990001,990003}', 'the town in the home''s municipality, not the largest');
reset role;
update public.move_part set day = day + 10 where plan_id = '00000000-0000-0000-0000-0000e4570d01';
set role service_role;
select test.assert(pg_temp.asked() = '{}', 'nothing is asked more than ten days before');
reset role;
update public.move_part set day = day - 10 where plan_id = '00000000-0000-0000-0000-0000e4570d01';
set role service_role;

insert into public.town_forecast (town_id, made_at, hours, fetched_at, attempted_at)
select t, now(), (
	select jsonb_agg(jsonb_build_object(
		'from', pg_temp.at(0, '00:00') + n * interval '6 hours',
		'to', pg_temp.at(0, '00:00') + (n + 1) * interval '6 hours',
		'temp', n, 'chance', 70, 'frozen', 0, 'gust', 8))
	from generate_series(0, 31) n
), now(), now() from unnest(array[990001, 990003]) t;
select test.assert(pg_temp.asked() = '{}', 'not again at once');
update public.town_forecast set fetched_at = now() - interval '1 hour', attempted_at = now() - interval '1 hour';
select test.assert(pg_temp.asked() = '{}', 'nor after an hour, days before');
reset role;
update public.move_part set day = day - 5 where id = :'out_id';
set role service_role;
select test.assert(pg_temp.asked() = '{990001}', 'each hour when it is near');
reset role;
update public.move_part set day = day + 5 where id = :'out_id';
set role service_role;
update public.town_forecast set fetched_at = now() - interval '3 hours', attempted_at = now() - interval '3 hours';
select test.assert(pg_temp.asked() = '{990001,990003}', 'every third hour');
update public.town_forecast set attempted_at = now();
select test.assert(pg_temp.asked() = '{}', 'a question that failed waits for the next run');
reset role;

-- The household's own
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4570a02"}', false);
set role authenticated;
select public.move_forecasts('00000000-0000-0000-0000-0000e4570b01') as seen \gset
select test.assert(
	:'seen'::jsonb -> :'out_id' ->> 'town' = 'Exempelvädret (Exempelkommun)'
		and :'seen'::jsonb -> :'in_id' ->> 'town' = 'Provvädret',
	'the municipality is named when there are several with the name');
select test.assert(:'seen'::jsonb -> :'trip_id' = :'seen'::jsonb -> :'out_id', 'a trip has the weather where it starts');
select test.assert(
	jsonb_array_length(:'seen'::jsonb -> :'out_id' -> 'hours') between 4 and 5
		and :'seen'::jsonb -> :'out_id' -> 'hours' -> 1 @> '{"chance": 70, "gust": 8, "frozen": 0}',
	'only the hours of the day');
select public.open_move_invite('00000000-0000-0000-0000-0000e4570b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4570d01' \gset
reset role;
select test.assert((select count(*) from jsonb_object_keys(:'seen'::jsonb)) = 3, 'and nothing for the part ten days ahead');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4570a03"}', false);
set role authenticated;
select test.assert(public.move_forecasts('00000000-0000-0000-0000-0000e4570b01') = '{}', 'another household sees none of it');
reset role;

-- A friend: the whole day's hours, whether or not the time shows
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert_raises($$select public.move_forecasts('00000000-0000-0000-0000-0000e4570b01')$$, 'permission denied', 'nobody reads them without signing in');
select public.shared_helper_page(:'token') -> 'invite' -> 'parts' -> 0 as part \gset
reset role;
select test.assert(:'part'::jsonb -> 'forecast' = :'seen'::jsonb -> :'out_id', 'a friend sees the forecast');
update public.move_invite set show_times = 'never' where plan_id = '00000000-0000-0000-0000-0000e4570d01';
set role anon;
select public.shared_helper_page(:'token') -> 'invite' -> 'parts' -> 0 as part \gset
reset role;
select test.assert(
	:'part'::jsonb -> 'starts_at' = 'null' and :'part'::jsonb -> 'forecast' = :'seen'::jsonb -> :'out_id',
	'a hidden time is not given away by it');

-- On a day when the clock is put forward, nine is still nine
insert into public.town_forecast (town_id, made_at, hours, fetched_at, attempted_at)
select 990002, now(), jsonb_build_array(jsonb_build_object(
	'from', (day + time '09:00') at time zone 'Europe/Stockholm',
	'to', (day + time '12:00') at time zone 'Europe/Stockholm',
	'temp', 4, 'chance', 70, 'frozen', 0, 'gust', 8)), now(), now()
from (select last - extract(dow from last)::integer as day
	from (select make_date(extract(year from now())::integer + 1, 3, 31) as last) l) spring;
update public.listing set municipality = 'Storkommun' where id = '00000000-0000-0000-0000-0000e4570b01';
select test.assert(
	private.part_forecast(jsonb_populate_record(p, jsonb_build_object('day', (
		select last - extract(dow from last)::integer
		from (select make_date(extract(year from now())::integer + 1, 3, 31) as last) l
	)))) -> 'hours' -> 0 @> '{"from": 9, "to": 12}',
	'the hours are the clock''s')
from public.move_part p where p.id = :'out_id';
update public.listing set municipality = 'Exempelkommun' where id = '00000000-0000-0000-0000-0000e4570b01';
-- Who is told
set role service_role;
select test.assert(pg_temp.told(3, '16:59') = '[]' and pg_temp.told(2, '18:00') = '[]', 'not before five two days before');
select pg_temp.told(3, '17:00') as pending \gset
select test.assert(
	jsonb_array_length(:'pending'::jsonb) = 2 and :'pending'::jsonb -> 0 @> jsonb_build_object(
		'told', null, 'friends', false, 'day', pg_temp.today() + 5)
		and jsonb_array_length(:'pending'::jsonb -> 0 -> 'parts') = 3,
	'both members, with the parts of these days');
reset role;
insert into public.move_helper (id, household_id, plan_id, name) values
	('00000000-0000-0000-0000-0000e4570e01', '00000000-0000-0000-0000-0000e4570c01', '00000000-0000-0000-0000-0000e4570d01', 'Provvän');
insert into public.move_helper_part (helper_id, part_id, plan_id, household_id, day)
	values ('00000000-0000-0000-0000-0000e4570e01', :'out_id', '00000000-0000-0000-0000-0000e4570d01',
		'00000000-0000-0000-0000-0000e4570c01', pg_temp.today() + 4);
set role service_role;
select test.assert(pg_temp.told(3, '17:00') -> 0 -> 'friends' = 'false', 'a yes to another day is nobody to write to');
reset role;
update public.move_helper_part set day = pg_temp.today() + 5 where part_id = :'out_id';
set role service_role;
select test.assert(pg_temp.told(3, '17:00') -> 0 -> 'friends' = 'true', 'somebody who comes is');
select test.assert(jsonb_array_length(pg_temp.told(4, '08:00')) = 2, 'also the morning after, when quiet hours held it');
insert into public.move_weather_notice (plan_id, user_id, day)
	select (r ->> 'plan_id')::uuid, (r ->> 'user_id')::uuid, (r ->> 'day')::date
	from jsonb_array_elements(:'pending'::jsonb) r;
select test.assert(pg_temp.told(3, '18:00') = '[]' and pg_temp.told(4, '18:00') = '[]', 'once for the whole move');
reset role;
update public.move_part set day = day - 2 where plan_id = '00000000-0000-0000-0000-0000e4570d01';
set role service_role;
select test.assert(jsonb_array_length(pg_temp.told(1, '18:00')) = 2, 'again when the move has been brought forward');
reset role;
update public.move_part set day = day + 2 where plan_id = '00000000-0000-0000-0000-0000e4570d01';
set role service_role;
delete from public.move_weather_notice;
update public.town_forecast set made_at = now() - interval '25 hours';
select test.assert(pg_temp.told(3, '17:00') = '[]', 'nobody is told by an old forecast');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4570a01"}', false);
set role authenticated;
select test.assert(public.move_forecasts('00000000-0000-0000-0000-0000e4570b01') = '{}', 'an old forecast does not show');
reset role;

delete from public.household where id in ('00000000-0000-0000-0000-0000e4570c01', '00000000-0000-0000-0000-0000e4570c02');
delete from public.town where id in (990001, 990002, 990003);
delete from auth.users where email like '%.weather@example.com';
