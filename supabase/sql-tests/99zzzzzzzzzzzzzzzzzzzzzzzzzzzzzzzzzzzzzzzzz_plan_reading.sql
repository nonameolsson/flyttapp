-- Tests for what AI reads off a floor plan and the corrected rooms (spec
-- 7.21). Kim and Lo share a household, Max has another. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000e0a01', 'kim.plan@example.com'),
	('00000000-0000-0000-0000-0000000e0a03', 'max.plan@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a03"}', false);
select public.create_household('Max hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a01"}', false);
select public.create_household('Kims hushåll');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000e0b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000e0a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000000e0b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000e0a03'),
		'Påhittade gatan 1', 'apartment');

-- Members cannot start or write a reading themselves.
set role authenticated;
select test.assert_raises(
	$$select public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p')$$,
	'permission denied', 'members cannot claim a reading'
);
select test.assert_raises(
	$$insert into public.plan_reading (listing_id, plan_url, household_id)
		values ('00000000-0000-0000-0000-0000000e0b01', 'p', private.current_household_id())$$,
	'permission denied', 'members cannot write a reading'
);
reset role;

set role service_role;
select test.assert(public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p'), 'the first asks AI');
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p'),
	'a second page waits for the first'
);
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0bff', 'p'), 'an unknown home is refused'
);
update public.plan_reading set failed = true where plan_url = 'p';
select test.assert(public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p'), 'a failed one can be tried again');
update public.plan_reading set failed = true where plan_url = 'p';
select test.assert(public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p'), 'and a third time');
update public.plan_reading set failed = true where plan_url = 'p';
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'p'), 'but not a fourth'
);
update public.plan_reading set reading = '{"kind":"flat","scale":null,"rooms":[],"doors":[],"furniture":[],"wardrobes":[],"windows":[],"north":null}', model = 'm', failed = false
	where plan_url = 'p';
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b03', 'p'), 'a plan already read is not read again'
);
select test.assert(
	(select reading ->> 'kind' = 'flat' and model = 'm' from public.plan_reading
			where listing_id = '00000000-0000-0000-0000-0000000e0b03'),
	'another household gets the same plan''s reading'
);
reset role;

set role authenticated;
select test.assert((select count(*) = 1 from public.plan_reading), 'a member reads only their household''s readings');
insert into public.plan_rooms (listing_id, plan_url, rooms) values
	('00000000-0000-0000-0000-0000000e0b01', 'p', '[{"name":"Kök","x1":0,"y1":0.1,"x2":0.5,"y2":1}]');
insert into public.plan_rooms (listing_id, plan_url, rooms) values
	('00000000-0000-0000-0000-0000000e0b01', 'p', '[]')
on conflict (listing_id, plan_url) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, rooms = excluded.rooms;
update public.plan_rooms set rooms = '[{"name":"Kök","x1":0,"y1":0.1,"x2":0.5,"y2":1}]';
select test.assert(
	public.export_my_data()::jsonb #>> '{listing,0,plan_rooms,0,rooms,0,name}' = 'Kök',
	'the download has the corrected rooms'
);
select test.assert_raises(
	format('update public.plan_rooms set rooms = %L', bad), 'plan_rooms_rooms_check', 'refused: ' || bad
) from unnest(array[
	'{}', '[1]', '[{"name":"Kök"}]',
	'[{"name":"","x1":0,"y1":0,"x2":1,"y2":1}]',
	'[{"name":"Kök 19900101-1234","x1":0,"y1":0,"x2":1,"y2":1}]',
	'[{"name":"Kök","x1":0.5,"y1":0,"x2":0.5,"y2":1}]',
	'[{"name":"Kök","x1":0,"y1":0,"x2":1.2,"y2":1}]',
	'[{"name":"Kök","x1":"0","y1":0,"x2":1,"y2":1}]',
	'[{"name":"Kök","x1":0,"y1":0,"x2":1,"y2":1,"z":1}]'
]) bad;
select test.assert_raises(
	$$insert into public.plan_rooms (listing_id, plan_url, rooms)
		values ('00000000-0000-0000-0000-0000000e0b03', 'p', '[]')$$,
	'listing_not_in_household', 'another household''s home is refused'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a03"}', false);
select test.assert((select count(*) = 0 from public.plan_rooms), 'another household sees no rooms');
reset role;

-- A plan that was read before AI looked for windows and north is read once more, and keeps the rest.
insert into public.plan_reading (listing_id, plan_url, household_id, reading)
select id, 'old', household_id, '{"kind":"flat","scale":null,"rooms":[1],"doors":[],"furniture":[3],"wardrobes":[4]}' from public.listing
where id in ('00000000-0000-0000-0000-0000000e0b01', '00000000-0000-0000-0000-0000000e0b03');
alter table public.plan_reading disable trigger user;
update public.plan_reading set updated_at = now() - interval '1 hour' where plan_url = 'old';
alter table public.plan_reading enable trigger user;
set role service_role;
select test.assert(public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'old'), 'it is asked about windows');
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b01', 'old'), 'but by one page at a time'
);
update public.plan_reading set reading = reading || '{"furniture":[2],"windows":[5],"north":null}'
	where plan_url = 'old' and listing_id = '00000000-0000-0000-0000-0000000e0b01';
select test.assert(
	not public.claim_plan_reading('00000000-0000-0000-0000-0000000e0b03', 'old'), 'another household gets the windows'
);
select test.assert(
	(select reading = '{"kind":"flat","scale":null,"rooms":[1],"doors":[],"furniture":[3],"wardrobes":[4],"windows":[5],"north":null}' from public.plan_reading
			where plan_url = 'old' and listing_id = '00000000-0000-0000-0000-0000000e0b03'),
	'with its own rooms and furniture kept'
);
reset role;

-- The drawing's own furniture, as a member marked it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a01"}', false);
insert into public.plan_cleared (listing_id, plan_url, pieces) values
	('00000000-0000-0000-0000-0000000e0b01', 'p', '[]');
insert into public.plan_cleared (listing_id, plan_url, pieces) values
	('00000000-0000-0000-0000-0000000e0b01', 'p', '[{"name":"Soffa","x1":0,"y1":0.1,"x2":0.5,"y2":1}]')
on conflict (listing_id, plan_url) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, pieces = excluded.pieces;
select test.assert(
	public.export_my_data()::jsonb #>> '{listing,0,plan_cleared,0,pieces,0,name}' = 'Soffa',
	'the download has the cleared furniture'
);
select test.assert_raises(
	$$update public.plan_cleared set pieces = '[{"name":"Soffa"}]'$$, 'plan_cleared_pieces_check', 'a piece needs its place'
);
select test.assert_raises(
	$$insert into public.plan_cleared (listing_id, plan_url, pieces)
		values ('00000000-0000-0000-0000-0000000e0b03', 'p', '[]')$$,
	'listing_not_in_household', 'another household''s home is refused'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a03"}', false);
select test.assert((select count(*) = 0 from public.plan_cleared), 'another household sees none of it');
reset role;
