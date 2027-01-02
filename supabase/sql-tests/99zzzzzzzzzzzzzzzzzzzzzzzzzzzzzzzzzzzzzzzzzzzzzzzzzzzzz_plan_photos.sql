-- Tests for corrections that photos suggest (issue #403, spec 7.21): what AI found and what a
-- household has said no to. Kim and Max have a household each. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e7f00a01', 'kim.photos@example.com'),
	('00000000-0000-0000-0000-0000e7f00a03', 'max.photos@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7f00a03"}', false);
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7f00a01"}', false);
select public.create_household('Kims hushåll');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e7f00b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e7f00a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000e7f00b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e7f00a03'),
		'Påhittade gatan 1', 'apartment');

set role authenticated;
select test.assert_raises(
	$$select public.claim_plan_photos('00000000-0000-0000-0000-0000e7f00b01', 'p', repeat('a', 32))$$,
	'permission denied', 'members cannot claim a comparison'
);
select test.assert_raises(
	$$insert into public.plan_photo_reading (listing_id, plan_url, household_id, photos_hash)
		values ('00000000-0000-0000-0000-0000e7f00b01', 'p', private.current_household_id(), repeat('a', 32))$$,
	'permission denied', 'members cannot write a comparison'
);
reset role;

create function pg_temp.claim(p_listing text, p_hash text) returns boolean language sql as $$
	select public.claim_plan_photos(('00000000-0000-0000-0000-0000e7f00' || p_listing)::uuid, 'p', repeat(p_hash, 32));
$$;
set role service_role;
select test.assert(pg_temp.claim('b01', 'a'), 'the first asks AI');
select test.assert(not pg_temp.claim('b01', 'a'), 'a second page waits for the first');
select test.assert(not pg_temp.claim('bff', 'a'), 'an unknown home is refused');
update public.plan_photo_reading set failed = true;
select test.assert(pg_temp.claim('b01', 'a'), 'a failed one can be tried again');
update public.plan_photo_reading set failed = true;
select test.assert(pg_temp.claim('b01', 'a'), 'and a third time');
update public.plan_photo_reading set failed = true;
select test.assert(not pg_temp.claim('b01', 'a'), 'but not a fourth');
select test.assert(pg_temp.claim('b01', 'b'), 'other photos are compared');
update public.plan_photo_reading set compared = '{"found":[],"unsure":false}', model = 'm';
select test.assert(not pg_temp.claim('b01', 'b'), 'what is compared is not compared again');
select test.assert(pg_temp.claim('b03', 'b'), 'another household has its own, as its rooms may differ');
reset role;

set role authenticated;
select test.assert((select count(*) = 1 from public.plan_photo_reading), 'a member reads only their household''s');
insert into public.plan_photo_no (listing_id, plan_url, kind, x, y) values
	('00000000-0000-0000-0000-0000e7f00b01', 'p', 'window_missing', 0.25, 0.5),
	('00000000-0000-0000-0000-0000e7f00b01', 'p', 'balcony', -0.1, 0.5);
insert into public.plan_photo_no (listing_id, plan_url, kind, x, y) values
	('00000000-0000-0000-0000-0000e7f00b01', 'p', 'balcony', -0.1, 0.5)
	on conflict (listing_id, plan_url, kind, x, y) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, kind = excluded.kind,
		x = excluded.x, y = excluded.y;
select test.assert((select count(*) = 2 from public.plan_photo_no), 'the same no twice is one');
select test.assert(
	jsonb_array_length(public.export_my_data()::jsonb #> '{listing,0,plan_photo_no}') = 2,
	'the download has what was said no to'
);
delete from public.plan_photo_no where kind = 'balcony';
select test.assert((select count(*) = 1 from public.plan_photo_no), 'a no can be taken back');
select test.assert_raises(
	$$insert into public.plan_photo_no (listing_id, plan_url, kind, x, y)
		values ('00000000-0000-0000-0000-0000e7f00b01', 'p', 'wall', 0, 0)$$,
	'plan_photo_no_kind_check', 'only what can be suggested'
);
select test.assert_raises(
	$$insert into public.plan_photo_no (listing_id, plan_url, kind, x, y)
		values ('00000000-0000-0000-0000-0000e7f00b01', 'p', 'balcony', 2, 0)$$,
	'plan_photo_no_x_check', 'by the drawing'
);
select test.assert_raises(
	$$insert into public.plan_photo_no (listing_id, plan_url, kind, x, y)
		values ('00000000-0000-0000-0000-0000e7f00b03', 'p', 'balcony', 0, 0)$$,
	'listing_not_in_household', 'not for another household''s home'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7f00a03"}', false);
select test.assert((select count(*) = 0 from public.plan_photo_no), 'another household sees no answers');
delete from public.plan_photo_no;
reset role;
select test.assert((select count(*) = 1 from public.plan_photo_no), 'and takes none back');
