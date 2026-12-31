-- Tests for what is around a home (spec 7.18). Vera and Wille are in
-- different households; places and positions are made up (in the sea).

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000f91', 'vera.area@example.com'),
	('00000000-0000-0000-0000-000000000f92', 'wille.area@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f92"}', false);
set role authenticated;
select public.create_household('Willes hushåll');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f91"}', false);
set role authenticated;
select public.create_household('Veras hushåll');
reset role;

-- Two homes a few metres apart, one without a position and one removed.
insert into public.listing (id, household_id, address, lat, lng, removed_at)
select v.id::uuid, p.household_id, v.address, v.lat, v.lng, v.removed_at::timestamptz
	from public.profile p, (values
		('00000000-0000-0000-0000-0000000f9111', 'Påhittad 1', 54.50012, 16.50021, null),
		('00000000-0000-0000-0000-0000000f9112', 'Påhittad 2', 54.49989, 16.49979, null),
		('00000000-0000-0000-0000-0000000f9113', 'Påhittad 3', null, null, null),
		('00000000-0000-0000-0000-0000000f9114', 'Påhittad 4', 54.6, 16.6, '2026-12-01')
	) as v (id, address, lat, lng, removed_at)
	where p.id = '00000000-0000-0000-0000-000000000f91';

set role service_role;
select test.assert(
	(select count(*) = 1 from public.pending_surroundings(100) where cell_lat = 54500 and cell_lng = 16500),
	'homes near each other are one lookup'
);
select test.assert(
	(select count(*) = 0 from public.pending_surroundings(100) where cell_lat = 54600),
	'a removed listing is not looked up'
);

-- A lookup that failed waits an hour, then comes back.
insert into public.surroundings (cell_lat, cell_lng) values (54500, 16500);
select test.assert(
	(select count(*) = 0 from public.pending_surroundings(100) where cell_lat = 54500),
	'a place just asked about waits'
);
update public.surroundings set attempted_at = now() - interval '1 hour' where cell_lat = 54500;
select test.assert(
	(select count(*) = 1 from public.pending_surroundings(100) where cell_lat = 54500),
	'a failed place is tried again'
);

update public.surroundings
	set features = '[{"kind":"park","name":"Påhittade parken","lines":[[[54.5,16.5]]]}]', fetched_at = now()
	where cell_lat = 54500;
select test.assert(
	(select count(*) = 0 from public.pending_surroundings(100) where cell_lat = 54500),
	'a found place is not asked about again'
);
update public.surroundings set fetched_at = now() - interval '91 days' where cell_lat = 54500;
select test.assert(
	(select count(*) = 1 from public.pending_surroundings(100) where cell_lat = 54500),
	'a place is refreshed after 90 days'
);
select test.assert_raises(
	$$update public.surroundings set fetched_at = null where cell_lat = 54500$$,
	'surroundings_fetched',
	'features and the time they were found go together'
);
reset role;

set role authenticated;
select test.assert(
	(select cell_lat = 54500 and cell_lng = 16500 and jsonb_array_length(features) = 1
		from public.listing_surroundings('00000000-0000-0000-0000-0000000f9112')),
	'a member reads what is around their listing'
);
select test.assert(
	(select cell_lat = 54600 and features is null and attempted_at is null
		from public.listing_surroundings('00000000-0000-0000-0000-0000000f9114')),
	'before a lookup the place comes without contents'
);
select test.assert(
	(select count(*) = 0 from public.listing_surroundings('00000000-0000-0000-0000-0000000f9113')),
	'a listing without a position has no surroundings'
);
select test.assert_raises(
	'select * from public.surroundings', 'permission denied', 'members cannot read the table'
);
select test.assert_raises(
	'select * from public.pending_surroundings()', 'permission denied', 'members cannot list places'
);
-- The way the balcony faces is the household's.
select public.set_listing_facing('00000000-0000-0000-0000-0000000f9111', 'sw');
select test.assert(
	(select facing = 'sw' from public.listing where id = '00000000-0000-0000-0000-0000000f9111'),
	'a member sets the way the balcony faces'
);
select test.assert_raises(
	$$select public.set_listing_facing('00000000-0000-0000-0000-0000000f9111', 'up')$$,
	'listing_facing_check',
	'only the eight directions'
);
select public.set_listing_facing('00000000-0000-0000-0000-0000000f9111', null);
select test.assert(
	(select facing is null from public.listing where id = '00000000-0000-0000-0000-0000000f9111'),
	'and clears it'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f92"}', false);
select test.assert_raises(
	$$select public.set_listing_facing('00000000-0000-0000-0000-0000000f9111', 'n')$$,
	'listing_not_found',
	'another household cannot set it'
);
select test.assert(
	(select count(*) = 0 from public.listing_surroundings('00000000-0000-0000-0000-0000000f9111')),
	'another household''s listing gives nothing'
);
reset role;

set role anon;
select test.assert_raises(
	$$select * from public.listing_surroundings('00000000-0000-0000-0000-0000000f9111')$$,
	'permission denied',
	'signed-out visitors cannot call it'
);
select test.assert_raises(
	$$select public.set_listing_facing('00000000-0000-0000-0000-0000000f9111', 'n')$$,
	'permission denied',
	'signed-out visitors cannot set the way it faces'
);
reset role;

insert into public.job_run (run_id, stage, started_at, finished_at)
values (gen_random_uuid(), 'surroundings', now(), now());
