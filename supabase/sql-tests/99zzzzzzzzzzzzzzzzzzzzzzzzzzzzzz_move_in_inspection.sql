-- Tests for the move-in inspection (issue #224, spec 7.19). Ada and Bea share a
-- household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000022a1', 'ada.inspection@example.com'),
	('00000000-0000-0000-0000-0000000022a2', 'bea.inspection@example.com'),
	('00000000-0000-0000-0000-0000000022a3', 'cleo.inspection@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a1"}', false);
select public.create_household('Adas hushåll');
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000022a1')
	where id = '00000000-0000-0000-0000-0000000022a2';

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000224a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000022a1'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000000224a3',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000022a3'),
		'Annan gata 3', 'house');

set role anon;
select test.assert_raises(
	'select * from public.move_in_inspection', 'permission denied', 'anon cannot read inspections'
);
select test.assert_raises(
	$$select public.start_move_in_inspection(gen_random_uuid(), '2027-03-01', '[]')$$,
	'permission denied',
	'anon cannot start one'
);
reset role;

-- Ada starts the inspection with its rooms; a second start adds nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a1"}', false);
set role authenticated;
select public.start_move_in_inspection(
	'00000000-0000-0000-0000-0000000224a1',
	'2027-03-01',
	'[{"id":"00000000-0000-0000-0000-00000224b001","kind":"hall","number":null,"position":0},
	  {"id":"00000000-0000-0000-0000-00000224b002","kind":"kitchen","number":null,"position":1}]'
);
select public.start_move_in_inspection(
	'00000000-0000-0000-0000-0000000224a1',
	'2027-04-01',
	'[{"id":"00000000-0000-0000-0000-00000224b003","kind":"bathroom","number":null,"position":0}]'
);
select test.assert(
	(select inspected_on = '2027-03-01' and created_by = auth.uid() from public.move_in_inspection)
		and (select count(*) = 2 from public.inspection_room),
	'the first start stands'
);
select test.assert_raises(
	$$select public.start_move_in_inspection('00000000-0000-0000-0000-0000000224a3', '2027-03-01', '[]')$$,
	'listing_not_in_household',
	'another household''s listing takes no inspection here'
);
select test.assert_raises(
	$$update public.inspection_room set note = 'Kund 19811218-9876'$$,
	'inspection_room_note_check',
	'a personal identity number is not stored in a note'
);
select test.assert_raises(
	$$update public.move_in_inspection set electricity = '811218-9876'$$,
	'move_in_inspection_electricity_check',
	'nor as a meter reading'
);
select test.assert_raises(
	$$insert into public.inspection_room (id, listing_id, kind)
		values (gen_random_uuid(), '00000000-0000-0000-0000-0000000224a1', 'other')$$,
	'inspection_room_check',
	'a room of one''s own has a name'
);

-- Bea writes on a room, and the row says so.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a2"}', false);
update public.inspection_room set condition = 'faults', note = 'Repa i golvet'
	where id = '00000000-0000-0000-0000-00000224b001';
update public.move_in_inspection set keys = 3, tags = 2, electricity = '12345 kWh';
select test.assert(
	(select updated_by = auth.uid() from public.inspection_room
		where id = '00000000-0000-0000-0000-00000224b001')
		and (select updated_by = auth.uid() and created_by <> auth.uid() from public.move_in_inspection),
	'who changed it last is kept'
);

-- A fault found later, and photos of a room, of the fault and of the home.
insert into public.inspection_fault (id, listing_id, room_id, body, found_on) values
	('00000000-0000-0000-0000-00000224f001', '00000000-0000-0000-0000-0000000224a1',
		'00000000-0000-0000-0000-00000224b002', 'Kranen droppar', '2027-03-09');
insert into public.inspection_photo (id, listing_id, room_id, fault_id, taken_at) values
	('00000000-0000-0000-0000-00000224c001', '00000000-0000-0000-0000-0000000224a1',
		'00000000-0000-0000-0000-00000224b001', null, '2999-01-01'),
	('00000000-0000-0000-0000-00000224c002', '00000000-0000-0000-0000-0000000224a1',
		null, '00000000-0000-0000-0000-00000224f001', now()),
	('00000000-0000-0000-0000-00000224c003', '00000000-0000-0000-0000-0000000224a1', null, null, now());
select test.assert(
	(select bool_and(
			path = household_id || '/' || listing_id || '/inspection/' || id || '.jpg'
			and small_path = household_id || '/' || listing_id || '/inspection/' || id || '-small.jpg'
			and taken_at <= now() and uploaded_by = auth.uid())
		from public.inspection_photo),
	'the database names the files, and no photo is from the future'
);
insert into storage.objects (bucket_id, name) select 'viewing-photos', path from public.inspection_photo;
update public.inspection_photo set uploaded_at = now();
select test.assert_raises(
	$$insert into public.inspection_photo (id, listing_id, room_id, fault_id) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000224a1',
			'00000000-0000-0000-0000-00000224b001', '00000000-0000-0000-0000-00000224f001')$$,
	'inspection_photo_check',
	'a photo shows a room or a fault, not both'
);
select test.assert_raises(
	$$insert into public.inspection_photo (id, listing_id, path) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000224a1', 'elsewhere.jpg')$$,
	'permission denied',
	'a member cannot choose the path'
);

-- Cleo sees nothing and can add nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a3"}', false);
select test.assert(
	(select count(*) = 0 from public.move_in_inspection)
		and (select count(*) = 0 from public.inspection_room)
		and (select count(*) = 0 from public.inspection_fault)
		and (select count(*) = 0 from public.inspection_photo)
		and (select count(*) = 0 from storage.objects),
	'another household sees none of it'
);
select test.assert_raises(
	$$insert into public.inspection_room (id, listing_id, kind)
		values (gen_random_uuid(), '00000000-0000-0000-0000-0000000224a1', 'hall')$$,
	'foreign key',
	'nor adds a room to it'
);
select test.assert_raises(
	$$insert into storage.objects (bucket_id, name)
		select 'viewing-photos', 'someone/else.jpg'$$,
	'row-level security',
	'nor uploads a file'
);

-- The export has the inspection, without saying where the files are.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000022a1"}', false);
select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select i ->> 'electricity' = '12345 kWh'
			and i ->> 'updated_by' = 'other member'
			and jsonb_array_length(i -> 'inspection_room') = 2
			and jsonb_array_length(i -> 'inspection_fault') = 1
			and jsonb_array_length(i -> 'inspection_photo') = 3
			and not (i -> 'inspection_photo' -> 0 ?| array['path', 'small_path'])
		from jsonb_array_elements((:'ada'::jsonb) -> 'listing') l,
			lateral (select l -> 'move_in_inspection' as i) x
		where l ->> 'id' = '00000000-0000-0000-0000-0000000224a1'),
	'the export lists the inspection'
);

-- A removed room takes its photos, and leaves its faults without a room.
delete from public.inspection_room where id in
	('00000000-0000-0000-0000-00000224b001', '00000000-0000-0000-0000-00000224b002');
select test.assert(
	(select count(*) = 2 from public.inspection_photo)
		and (select room_id is null and listing_id is not null from public.inspection_fault),
	'a removed room leaves the fault'
);
reset role;
select test.assert(
	(select count(*) = 2 from public.viewing_photo_removal
		where path like '%/inspection/00000000-0000-0000-0000-00000224c001%'),
	'its photo''s files are queued for removal'
);

-- Removing the listing removes everything and queues the rest.
delete from public.listing where id = '00000000-0000-0000-0000-0000000224a1';
select test.assert(
	(select count(*) = 0 from public.move_in_inspection
			where listing_id = '00000000-0000-0000-0000-0000000224a1')
		and (select count(*) = 6 from public.viewing_photo_removal
			where path like '%/00000000-0000-0000-0000-0000000224a1/inspection/%'),
	'the listing takes the inspection with it'
);
