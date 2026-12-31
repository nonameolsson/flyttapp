-- Tests for a home's materials in 3D (spec 7.21): what AI read off the ad's photos and
-- what a member corrected. Kim and Max have a household each. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e7000a01', 'kim.materials@example.com'),
	('00000000-0000-0000-0000-0000e7000a03', 'max.materials@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7000a03"}', false);
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7000a01"}', false);
select public.create_household('Kims hushåll');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e7000b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e7000a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000e7000b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e7000a03'),
		'Påhittade gatan 1', 'apartment');

set role authenticated;
select test.assert_raises(
	$$select public.claim_plan_materials('00000000-0000-0000-0000-0000e7000b01', 'p', repeat('a', 32))$$,
	'permission denied', 'members cannot claim a reading'
);
select test.assert_raises(
	$$insert into public.plan_materials_reading (listing_id, plan_url, household_id, photos_hash)
		values ('00000000-0000-0000-0000-0000e7000b01', 'p', private.current_household_id(), repeat('a', 32))$$,
	'permission denied', 'members cannot write a reading'
);
reset role;

create function pg_temp.claim(p_listing text, p_hash text) returns boolean language sql as $$
	select public.claim_plan_materials(('00000000-0000-0000-0000-0000e7000' || p_listing)::uuid, 'p', repeat(p_hash, 32));
$$;
set role service_role;
select test.assert(pg_temp.claim('b01', 'a'), 'the first asks AI');
select test.assert(not pg_temp.claim('b01', 'a'), 'a second page waits for the first');
select test.assert(not pg_temp.claim('bff', 'a'), 'an unknown home is refused');
update public.plan_materials_reading set failed = true;
select test.assert(pg_temp.claim('b01', 'a'), 'a failed one can be tried again');
update public.plan_materials_reading set failed = true;
select test.assert(pg_temp.claim('b01', 'a'), 'and a third time');
update public.plan_materials_reading set failed = true;
select test.assert(not pg_temp.claim('b01', 'a'), 'but not a fourth');
select test.assert(pg_temp.claim('b01', 'b'), 'new photos are read');
select test.assert((select attempts = 1 from public.plan_materials_reading), 'and tried afresh');
update public.plan_materials_reading set materials = '{"rooms":[],"kitchen":null}', model = 'm';
select test.assert(not pg_temp.claim('b01', 'b'), 'what is read is not read again');
select test.assert(not pg_temp.claim('b03', 'b'), 'nor for another household');
select test.assert(
	(select materials is not null and model = 'm' from public.plan_materials_reading
			where listing_id = '00000000-0000-0000-0000-0000e7000b03'),
	'which gets the same materials'
);
select test.assert(pg_temp.claim('b03', 'c'), 'the same plan with other photos is another home');
select test.assert(
	(select materials is null from public.plan_materials_reading
			where listing_id = '00000000-0000-0000-0000-0000e7000b03'),
	'without the first one''s materials'
);
reset role;

set role authenticated;
select test.assert((select count(*) = 1 from public.plan_materials_reading), 'a member reads only their household''s');
insert into public.plan_materials (listing_id, plan_url, materials) values
	('00000000-0000-0000-0000-0000e7000b01', 'p', '{"rooms":[],"kitchen":null}');
insert into public.plan_materials (listing_id, plan_url, materials) values
	('00000000-0000-0000-0000-0000e7000b01', 'p', '{
		"rooms":[{"x":0.2,"y":1,"floor":{"kind":"wood","colour":"#c9a273"},"wall":null}],
		"kitchen":{"fronts":"#ffffff","top":"#333333","units":[{"x1":0,"y1":0,"x2":0.5,"y2":0.1}]}}')
on conflict (listing_id, plan_url) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, materials = excluded.materials;
select test.assert(
	public.export_my_data()::jsonb #>> '{listing,0,plan_materials,0,materials,rooms,0,floor,kind}' = 'wood',
	'the download has the corrected materials'
);
select test.assert_raises(
	format('update public.plan_materials set materials = %L', bad),
	'plan_materials_materials_check', 'refused: ' || bad
) from unnest(array[
	'[]', '{}', '{"rooms":[]}', '{"rooms":[],"kitchen":null,"note":"x"}', '{"rooms":[1],"kitchen":null}',
	'{"rooms":[{"x":2,"y":0,"floor":null,"wall":null}],"kitchen":null}',
	'{"rooms":[{"x":0,"y":0,"floor":null}],"kitchen":null}',
	'{"rooms":[{"x":0,"y":0,"floor":{"kind":"lava","colour":"#c9a273"},"wall":null}],"kitchen":null}',
	'{"rooms":[{"x":0,"y":0,"floor":{"kind":"wood","colour":"red"},"wall":null}],"kitchen":null}',
	'{"rooms":[],"kitchen":{"fronts":"#ffffff","top":"#333333"}}',
	'{"rooms":[],"kitchen":{"fronts":"#ffffff","top":null,"units":[]}}',
	'{"rooms":[],"kitchen":{"fronts":"#ffffff","top":"#333333","units":[{"x1":1,"y1":0,"x2":0.5,"y2":0.1}]}}'
]) bad;
select test.assert_raises(
	$$insert into public.plan_materials (listing_id, plan_url, materials)
		values ('00000000-0000-0000-0000-0000e7000b03', 'p', '{"rooms":[],"kitchen":null}')$$,
	'listing_not_in_household', 'another household''s home is refused'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e7000a03"}', false);
select test.assert((select count(*) = 0 from public.plan_materials), 'another household sees none of it');
reset role;
