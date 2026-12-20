-- Tests for commute time as a scoring factor (spec 6, 7.8). Runs after
-- 99zzzzzz_places.sql, which gave Alice's household places, a listing and
-- travel times. All data here is made up.

\set ON_ERROR_STOP on
\set QUIET on

\set alice_household '(select household_id from public.profile where id = ''00000000-0000-0000-0000-00000000000a'')'

-- Fresh travel times from a listing to two own places and one default place.
delete from public.place where household_id = :alice_household and name like 'Plats %';
insert into public.listing (household_id, address, type, lat, lng)
values (:alice_household, 'Pendlargatan 3', 'apartment', 55.52, 14.33);
insert into public.place (household_id, name, category, lat, lng)
values (:alice_household, 'Skolan', 'school', 55.53, 14.34);
insert into public.commute_time (listing_id, place_id, mode, minutes, distance_m)
select l.id, p.id, m.mode,
	case when p.name = 'Skolan' then 20 when p.is_default then 5 else 10 end, 1000
from public.listing l
join public.place p on p.household_id = l.household_id
cross join (values ('walking'), ('cycling')) as m (mode)
where l.address = 'Pendlargatan 3' and p.name in ('Jobbet', 'Skolan', 'Platsby');

-- Members can set their commute preferences, within limits.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select commute_mode = 'cycling' and commute_target_min = 15 and commute_max_min = 45
		and commute_place_ids = '{}' and weight_commute = 0
		from public.user_preferences where user_id = auth.uid()),
	'commute preferences start at cycling, 15 to 45 minutes, all own places, weight 0'
);
update public.user_preferences set commute_mode = 'walking', commute_target_min = 10,
	commute_max_min = 30, weight_commute = 6 where user_id = auth.uid();
select test.assert_raises(
	$$update public.user_preferences set commute_max_min = 5 where user_id = auth.uid()$$,
	'user_preferences_commute_range_check',
	'the maximum must be above the target'
);
select test.assert_raises(
	$$update public.user_preferences set commute_mode = 'flying' where user_id = auth.uid()$$,
	'user_preferences_commute_mode_check',
	'the mode must be walking, cycling or driving'
);

-- Without chosen places, all own places count, not the default ones.
select test.assert(
	(select minutes = '{10,20}'::numeric[] or minutes = '{20,10}'::numeric[]
		from public.commute_minutes('walking')
		join public.listing l on l.id = listing_id where l.address = 'Pendlargatan 3'),
	'commute_minutes() uses all own places when none are chosen'
);
-- Chosen places count, default ones too.
select test.assert(
	(select minutes = '{5}'::numeric[]
		from public.commute_minutes('cycling', array(select id from public.place where name = 'Platsby'))
		join public.listing l on l.id = listing_id where l.address = 'Pendlargatan 3'),
	'commute_minutes() uses the chosen places'
);
select test.assert(
	(select count(*) from public.commute_minutes('driving')) = 0,
	'commute_minutes() returns nothing for a mode without travel times'
);
-- A hidden place no longer counts.
update public.place set hidden = true where name = 'Skolan';
select test.assert(
	(select minutes = '{10}'::numeric[]
		from public.commute_minutes('walking')
		join public.listing l on l.id = listing_id where l.address = 'Pendlargatan 3'),
	'commute_minutes() leaves out hidden places'
);
update public.place set hidden = false where name = 'Skolan';
reset role;

-- Carol sees nothing of Alice's household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.commute_minutes('walking')) = 0,
	'commute_minutes() only returns the member''s own household'
);
reset role;

set role anon;
select test.assert_raises(
	$$select * from public.commute_minutes('walking')$$,
	'permission denied',
	'anon cannot call commute_minutes()'
);
reset role;
select set_config('request.jwt.claims', '', false);
