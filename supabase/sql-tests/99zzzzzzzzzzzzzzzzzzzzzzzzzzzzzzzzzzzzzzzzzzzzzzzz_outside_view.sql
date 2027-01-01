-- Tests for the real surroundings in 3D (spec 7.21). Olle and Petra are in different
-- households; places and positions are made up (in the sea).

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000007a1', 'olle.view@example.com'),
	('00000000-0000-0000-0000-0000000007a2', 'petra.view@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007a2"}', false);
set role authenticated;
select public.create_household('Petras hushåll');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007a1"}', false);
set role authenticated;
select public.create_household('Olles hushåll');
reset role;

insert into public.listing (id, household_id, address, lat, lng)
select v.id::uuid, p.household_id, v.address, v.lat, v.lng
	from public.profile p, (values
		('00000000-0000-0000-0000-000000007a11', 'Påhittad 1', 54.70012, 16.70021),
		('00000000-0000-0000-0000-000000007a12', 'Påhittad 2', null, null)
	) as v (id, address, lat, lng)
	where p.id = '00000000-0000-0000-0000-0000000007a1';

set role authenticated;
select test.assert(
	(select cell_lat = 54700 and cell_lng = 16700 and outside is null and attempted_at is null
		from public.listing_outside('00000000-0000-0000-0000-000000007a11')),
	'before a lookup the place comes without contents'
);
select test.assert(
	(select count(*) = 0 from public.listing_outside('00000000-0000-0000-0000-000000007a12')),
	'a home without a position has no view'
);
reset role;

set role service_role;
insert into public.outside_view (cell_lat, cell_lng) values (54700, 16700);
select test.assert_raises(
	$$update public.outside_view set outside = '{}' where cell_lat = 54700$$,
	'outside_view_fetched',
	'the view and the time it was found go together'
);
update public.outside_view set outside = '{"houses":[]}', fetched_at = now() where cell_lat = 54700;
reset role;

set role authenticated;
select test.assert(
	(select outside = '{"houses":[]}' from public.listing_outside('00000000-0000-0000-0000-000000007a11')),
	'a member reads what is outside their home'
);
select test.assert_raises(
	'select * from public.outside_view', 'permission denied', 'members cannot read the table'
);

select public.set_listing_floor('00000000-0000-0000-0000-000000007a11', 3);
select test.assert(
	(select floor = 3 from public.listing where id = '00000000-0000-0000-0000-000000007a11'),
	'a member says which floor the home is on'
);
select test.assert_raises(
	$$select public.set_listing_floor('00000000-0000-0000-0000-000000007a11', -1)$$,
	'listing_floor_check',
	'no floor below the ground floor'
);
select test.assert(
	(select public.export_my_data() #>> '{household,listings,0,floor}' = '3'
		or public.export_my_data()::text like '%"floor": 3%'),
	'the floor is in the download of one''s data'
);
select public.set_listing_floor('00000000-0000-0000-0000-000000007a11', null);
select test.assert(
	(select floor is null from public.listing where id = '00000000-0000-0000-0000-000000007a11'),
	'and takes it back'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007a2"}', false);
select test.assert_raises(
	$$select public.set_listing_floor('00000000-0000-0000-0000-000000007a11', 2)$$,
	'listing_not_found',
	'another household cannot set it'
);
select test.assert(
	(select count(*) = 0 from public.listing_outside('00000000-0000-0000-0000-000000007a11')),
	'another household''s home gives nothing'
);
reset role;

set role anon;
select test.assert_raises(
	$$select * from public.listing_outside('00000000-0000-0000-0000-000000007a11')$$,
	'permission denied',
	'signed-out visitors cannot call it'
);
select test.assert_raises(
	$$select public.set_listing_floor('00000000-0000-0000-0000-000000007a11', 2)$$,
	'permission denied',
	'signed-out visitors cannot set the floor'
);
reset role;
