-- Tests for places and travel times (spec 7.8). Alice and Carol are in
-- different households (10_household.sql). All places here are made up.

\set ON_ERROR_STOP on
\set QUIET on

set role anon;
select test.assert_raises('select * from public.place', 'permission denied', 'anon cannot read places');
select test.assert_raises('select * from public.commute_time', 'permission denied', 'anon cannot read travel times');
reset role;

-- An area and a listing in Alice's household, made by the test itself.
\set alice_household '(select household_id from public.profile where id = ''00000000-0000-0000-0000-00000000000a'')'
insert into public.search_area (household_id, name, center_lat, center_lng, places_fetched_at)
values (:alice_household, 'Platsby', 55.5, 14.3, now());
insert into public.listing (household_id, address, type, lat, lng)
values (:alice_household, 'Påhittad gata 1', 'apartment', 55.51, 14.31);

-- Alice adds her workplace.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.place (name, category, lat, lng, address)
values ('Jobbet', 'work', 55.55, 14.35, 'Exempelvägen 2, Platsby');
select test.assert(
	(select household_id = private.current_household_id() and not is_default and created_by = auth.uid()
		from public.place where name = 'Jobbet'),
	'an own place belongs to the member''s household'
);
select test.assert_raises(
	$$insert into public.place (name, category, lat, lng) values ('Affären', 'grocery', 55, 14)$$,
	'place_own_category',
	'an own place cannot take a default category'
);
select test.assert_raises(
	$$insert into public.place (name, category, lat, lng, is_default) values ('x', 'work', 55, 14, true)$$,
	'permission denied',
	'a member cannot add a default place'
);
select test.assert_raises(
	$$insert into public.place (name, category, lat, lng) values (' ', 'work', 55, 14)$$,
	'place_name_check',
	'a place needs a name'
);
select test.assert_raises(
	$$insert into public.place (household_id, name, category, lat, lng)
		values ((select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000c'), 'x', 'work', 55, 14)$$,
	'permission denied',
	'a member cannot add a place to another household'
);
reset role;

-- Before any travel times, the listing is pending for Alice's workplace.
select test.assert(
	(select count(*) from public.pending_commute_times(:alice_household)) = 3,
	'a listing without travel times is pending once per mode'
);
set role authenticated;
select test.assert_raises(
	'select * from public.pending_commute_times()',
	'permission denied',
	'members cannot call pending_commute_times()'
);
reset role;

-- The server finds the area's default places and computes travel times
-- (as the table owner here; the server uses the service role).
insert into public.place (household_id, search_area_id, name, category, lat, lng, is_default, osm_id)
select household_id, id, 'Platsby', 'centre', center_lat, center_lng, true, 'center'
from public.search_area where name = 'Platsby';
insert into public.place (household_id, search_area_id, name, category, lat, lng, is_default, osm_id)
select household_id, id, 'Exempelbutiken', 'grocery', 55.52, 14.32, true, 'node/1'
from public.search_area where name = 'Platsby';
select test.assert_raises(
	$$insert into public.place (household_id, name, category, lat, lng, is_default)
		select household_id, 'x', 'bus', 55, 14, true from public.search_area where name = 'Platsby'$$,
	'place_default_has_area',
	'a default place needs its area and OpenStreetMap id'
);
insert into public.commute_time (listing_id, place_id, mode, minutes, distance_m)
select l.id, p.id, m.mode, 10, 2000
from public.listing l, public.place p, (values ('walking'), ('cycling'), ('driving')) as m (mode)
where l.address = 'Påhittad gata 1' and p.household_id = l.household_id;

select test.assert(
	(select count(*) from public.commute_time c join public.listing l on l.id = c.listing_id
		where l.address = 'Påhittad gata 1') = 9,
	'travel times are kept per listing, place and mode'
);
select test.assert(
	(select count(*) from public.pending_commute_times(:alice_household)) = 0,
	'a listing with every travel time is not pending'
);

-- Alice sees her places and travel times, and can hide a default place.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.place) = 3 and (select count(*) from public.commute_time) = 9,
	'a member sees the household''s places and travel times'
);
update public.place set hidden = true where osm_id = 'node/1';
select test.assert(
	(select hidden from public.place where osm_id = 'node/1'),
	'a member can hide a default place'
);
select test.assert_raises(
	$$update public.place set name = 'Annat namn' where osm_id = 'node/1'$$,
	'default_place_locked',
	'a member cannot change a default place'
);
select test.assert_raises(
	$$insert into public.commute_time (listing_id, place_id, mode) select listing_id, place_id, 'walking' from public.commute_time limit 1$$,
	'permission denied',
	'a member cannot write travel times'
);
-- Removing a default place does nothing; it can only be hidden.
delete from public.place where osm_id = 'node/1';
select test.assert(
	(select count(*) from public.place where is_default) = 2,
	'a member cannot remove a default place'
);

-- Moving her workplace clears its travel times, so they are computed again.
update public.place set lat = 55.56 where name = 'Jobbet';
select test.assert(
	(select count(*) from public.commute_time c join public.place p on p.id = c.place_id
		where p.name = 'Jobbet') = 0,
	'a place that moves loses its travel times'
);
reset role;

-- A listing that moves loses its travel times too.
update public.listing set lng = 14.4 where address = 'Påhittad gata 1';
select test.assert(
	(select count(*) from public.commute_time c join public.listing l on l.id = c.listing_id
		where l.address = 'Påhittad gata 1') = 0,
	'a listing that moves loses its travel times'
);

-- An area whose center moves has its default places looked up again.
update public.search_area set center_lat = 55.6 where name = 'Platsby';
select test.assert(
	(select places_fetched_at is null from public.search_area where name = 'Platsby'),
	'a moved area center clears places_fetched_at'
);
update public.search_area set name = 'Platsby' where name = 'Platsby';

-- Carol sees none of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.place) = 0 and (select count(*) from public.commute_time) = 0,
	'members cannot read other households'' places or travel times'
);
update public.place set hidden = false;
delete from public.place;
reset role;
select test.assert(
	(select count(*) from public.place where household_id = :alice_household) = 3,
	'members cannot change other households'' places'
);

-- Alice's data download holds her own places, not the default ones.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	jsonb_array_length(public.export_my_data() -> 'place') = 1
		and public.export_my_data() -> 'place' -> 0 ->> 'name' = 'Jobbet'
		and public.export_my_data() -> 'place' -> 0 ->> 'created_by' = 'you',
	'the data download holds the household''s own places'
);
reset role;

-- At most twenty own places per household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.place (name, category, lat, lng)
select 'Plats ' || n, 'other', 55, 14 from generate_series(1, 19) as n;
select test.assert_raises(
	$$insert into public.place (name, category, lat, lng) values ('En för mycket', 'other', 55, 14)$$,
	'too_many_places',
	'a household can have at most twenty own places'
);
reset role;
select set_config('request.jwt.claims', '', false);
