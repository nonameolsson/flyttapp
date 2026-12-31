-- Tests for removing a wrong looked-up position (issue #266, spec 7.8). Ines
-- and Joel are in different households. The streets are made up. Uses the
-- helpers of the geocoded addresses' tests.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000f61', 'ines.reject@example.com'),
	('00000000-0000-0000-0000-000000000f62', 'joel.reject@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000f601', 'Ineshemmet'),
	('00000000-0000-0000-0000-00000000f602', 'Joelhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000f601'
	where id = '00000000-0000-0000-0000-000000000f61';
update public.profile set household_id = '00000000-0000-0000-0000-00000000f602'
	where id = '00000000-0000-0000-0000-000000000f62';

select test.geo_fetch('boio', jsonb_build_array(test.geo_item('r1', 'Felgatan 4')), 'f601');
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('r1', 'Felgatan 4')), 'f602');
set role service_role;
select test.assert(public.save_geocoded_address('felgatan 4', 'linköping', 58.46, 15.66) = 2, 'found');
reset role;

insert into public.place (household_id, name, category, lat, lng, is_default)
values ('00000000-0000-0000-0000-00000000f601', 'Jobbet', 'work', 58.4, 15.6, false);
insert into public.commute_time (listing_id, place_id, mode, minutes)
select l.id, p.id, 'cycling', 12
from public.listing l, public.place p
where l.household_id = '00000000-0000-0000-0000-00000000f601' and p.household_id = l.household_id;

create table test.reject_ids as
	select id, household_id from public.listing where address = 'Felgatan 4';
grant select on test.reject_ids to authenticated;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f62"}', false);
select test.assert_raises(
	format('select public.set_listing_position_rejected(%L, true)',
		(select id from test.reject_ids where household_id = '00000000-0000-0000-0000-00000000f601')),
	'listing_not_found',
	'another household cannot remove the position'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select public.set_listing_position_rejected(
	(select id from test.reject_ids where household_id = '00000000-0000-0000-0000-00000000f601'), true);
reset role;

select test.assert(test.geo_at('Felgatan 4', 'f601') = 'none', 'the position is gone');
select test.assert(test.geo_at('Felgatan 4', 'f602') = '58.46,15.66,looked', 'the other household keeps it');
select test.assert(
	(select count(*) = 0 from public.commute_time c join public.listing l on l.id = c.listing_id
		where l.household_id = '00000000-0000-0000-0000-00000000f601'),
	'and so are its travel times'
);

-- The next hourly run: fetch, lookup list and a saved answer.
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('r1', 'Felgatan 4')), 'f601');
select test.assert(test.geo_at('Felgatan 4', 'f601') = 'none', 'the next fetch does not put it back');
delete from public.geocoded_address where address_key = 'felgatan 4';
delete from public.listing where household_id = '00000000-0000-0000-0000-00000000f602';
set role service_role;
select test.assert(test.geo_pending('felgatan 4') = 0, 'and it is not asked about again');
select test.assert(
	public.save_geocoded_address('felgatan 4', 'linköping', 58.46, 15.66) = 0,
	'nor given a saved answer'
);
reset role;

-- Undo.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select public.set_listing_position_rejected(
	(select id from test.reject_ids where household_id = '00000000-0000-0000-0000-00000000f601'), false);
reset role;
select test.assert(test.geo_at('Felgatan 4', 'f601') = '58.46,15.66,looked', 'undo brings it back');

-- A source's own position.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select public.set_listing_position_rejected(
	(select id from test.reject_ids where household_id = '00000000-0000-0000-0000-00000000f601'), true);
reset role;
select test.geo_fetch('qasa', jsonb_build_array(
	test.geo_item('rq', 'Felgatan 4', '{"lat": 58.47, "lng": 15.67}')), 'f601');
select test.assert(test.geo_at('Felgatan 4', 'f601') = '58.47,15.67', 'a position stated later is used');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select test.assert_raises(
	format('select public.set_listing_position_rejected(%L, true)',
		(select id from test.reject_ids where household_id = '00000000-0000-0000-0000-00000000f601')),
	'listing_not_found',
	'a stated position cannot be removed'
);
reset role;

-- Another address is looked up anew.
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('r2', 'Krokgatan 9')), 'f601');
set role service_role;
select test.assert(public.save_geocoded_address('krokgatan 9', 'linköping', 58.48, 15.68) = 1, 'found');
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select public.set_listing_position_rejected(
	(select id from public.listing where address = 'Krokgatan 9'), true);
reset role;
select test.geo_fetch('boio', jsonb_build_array(test.geo_item('r2', 'Krokgatan 11')), 'f601');
select test.assert(
	(select position_rejected_at is null from public.listing
		where household_id = '00000000-0000-0000-0000-00000000f601' and address = 'Krokgatan 11'),
	'a changed address drops the mark'
);

-- A home entered by hand keeps the position the member gave it: it is not a
-- looked-up one, so it cannot be removed, and correcting the address (spec 5)
-- leaves it alone.
insert into public.listing (household_id, title, address, area, lat, lng, created_by)
values ('00000000-0000-0000-0000-00000000f601', 'Egen lya', 'Egengatan 1', 'Linköping',
	58.41, 15.61, '00000000-0000-0000-0000-000000000f61');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000f61"}', false);
select test.assert_raises(
	format('select public.set_listing_position_rejected(%L, true)',
		(select id from public.listing where address = 'Egengatan 1')),
	'listing_not_found',
	'a position a member gave cannot be removed'
);
update public.listing set address = 'Egengatan 3' where address = 'Egengatan 1';
reset role;
select test.assert(test.geo_at('Egengatan 3', 'f601') = '58.41,15.61',
	'the corrected home keeps its position');

drop table test.reject_ids;
