-- Tests for doors on a floor plan and a piece's height (spec 7.21). Bo and Cim share a
-- household, Dag has another. Made-up people and addresses.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000d0070a01', 'bo.doors@example.com'),
	('00000000-0000-0000-0000-0000d0070a02', 'cim.doors@example.com'),
	('00000000-0000-0000-0000-0000d0070a03', 'dag.doors@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000d0070a03"}', false);
select public.create_household('Dags hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000d0070a01"}', false);
select public.create_household('Bos hushåll');
select public.invite_household_member('cim.doors@example.com');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000d0070b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000d0070a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000d0070b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000d0070a03'),
		'Påhittade gatan 3', 'apartment');

set role anon;
select test.assert_raises('select * from public.plan_door', 'permission denied', 'anon cannot read doors');
reset role;

set role authenticated;
insert into public.plan_door (listing_id, plan_url, x, y, width_cm) values
	('00000000-0000-0000-0000-0000d0070b01', 'p', 0.4321, 0.5, 73);
insert into public.plan_door (listing_id, plan_url, x, y, is_front) values
	('00000000-0000-0000-0000-0000d0070b01', 'p', 0.1, 0.5, true);

-- Cim chooses the other door, the way the app saves.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000d0070a02"}', false);
insert into public.plan_door (listing_id, plan_url, x, y, is_front) values
	('00000000-0000-0000-0000-0000d0070b01', 'p', 0.4321, 0.5, true)
on conflict (listing_id, plan_url, x, y) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url,
		x = excluded.x, y = excluded.y, is_front = excluded.is_front;
select test.assert(
	(select count(*) = 2 and count(*) filter (where is_front and x = 0.4321 and width_cm = 73) = 1
			and count(*) filter (where is_front) = 1 from public.plan_door),
	'there is one front door, and its width stays'
);
select test.assert(
	(select updated_by = '00000000-0000-0000-0000-0000d0070a01' from public.plan_door where x = 0.4321),
	'choosing the front door does not say who measured it'
);
update public.plan_door set width_cm = 74 where x = 0.4321;
select test.assert(
	(select updated_by = auth.uid() from public.plan_door where x = 0.4321), 'a new width does'
);
update public.plan_door set width_cm = 73 where x = 0.4321;
insert into public.plan_door (listing_id, plan_url, x, y, is_front) values
	('00000000-0000-0000-0000-0000d0070b01', 'p', 0.9, 0.9, true);
select test.assert(
	(select count(*) = 1 and min(x) = 0.9 from public.plan_door where is_front),
	'a door that nothing was said about can become the front one'
);
insert into public.plan_door (listing_id, plan_url, x, y, is_front) values
	('00000000-0000-0000-0000-0000d0070b01', 'other plan', 0.9, 0.9, true);
select test.assert(
	(select count(*) = 2 from public.plan_door where is_front), 'each floor plan has its own'
);

select test.assert_raises('update public.plan_door set width_cm = 30', 'plan_door_width_cm_check', 'too narrow for a door');
select test.assert_raises('update public.plan_door set width_cm = 400', 'plan_door_width_cm_check', 'too wide for a door');
select test.assert_raises('update public.plan_door set x = 2', 'plan_door_x_check', 'a door is on the drawing');
select test.assert_raises(
	$$insert into public.plan_door (listing_id, plan_url, x, y, width_cm)
		values ('00000000-0000-0000-0000-0000d0070b03', 'p', 0.5, 0.5, 80)$$,
	'listing_not_in_household', 'another household''s home is refused'
);
select test.assert_raises(
	'update public.plan_door set household_id = gen_random_uuid()',
	'permission denied', 'a door cannot be given to another household'
);

insert into public.furniture (name, width_cm, depth_cm) values ('Soffa', 220, 95);
select test.assert(
	(select height_cm is null and not in_parts from public.furniture), 'a piece needs no height'
);
update public.furniture set height_cm = 82, in_parts = true;
select test.assert_raises('update public.furniture set height_cm = 0', 'furniture_height_cm_check', 'a height is above zero');

select public.export_my_data()::jsonb as cim \gset
select test.assert(
	:'cim'::jsonb #>> '{furniture,0,height_cm}' = '82'
		and :'cim'::jsonb #>> '{furniture,0,in_parts}' = 'true'
		and jsonb_array_length(:'cim'::jsonb #> '{listing,0,plan_door}') = 4
		and jsonb_path_exists(:'cim'::jsonb, '$.listing[0].plan_door[*] ? (@.width_cm == 73)'),
	'the download has the height and the doors'
);
select test.assert(
	jsonb_path_exists(:'cim'::jsonb, '$.listing[0].plan_door[*] ? (exists (@.updated_by))')
		and position('0000d0070a01' in :'cim'::jsonb #>> '{listing,0,plan_door}') = 0,
	'the other member''s id is not in it'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000d0070a03"}', false);
select test.assert((select count(*) = 0 from public.plan_door), 'another household sees no doors');
update public.plan_door set width_cm = 100;
delete from public.plan_door;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000d0070a01"}', false);
select test.assert(
	(select count(*) = 4 and max(width_cm) = 73 from public.plan_door),
	'nor can it change or remove them'
);
delete from public.plan_door where plan_url = 'other plan';
select test.assert((select count(*) = 3 from public.plan_door), 'a member can take back what was said');
reset role;
