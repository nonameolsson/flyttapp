-- Tests for moving boxes (issue #354, spec 7.19). Ada and Bea share a
-- household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000035a1', 'ada.boxes@example.com'),
	('00000000-0000-0000-0000-0000000035a2', 'bea.boxes@example.com'),
	('00000000-0000-0000-0000-0000000035a3', 'cleo.boxes@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a1"}', false);
select public.create_household('Adas hushåll');
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000035a1')
	where id = '00000000-0000-0000-0000-0000000035a2';

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000354a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000035a1'),
		'Påhittade gatan 1', 'apartment');

set role anon;
select test.assert_raises(
	'select * from public.moving_box', 'permission denied', 'anon cannot read boxes'
);
select test.assert_raises(
	'select * from public.moving_box_photo', 'permission denied', 'nor their photos'
);
reset role;

-- Ada makes a plan, which can start with the packing task, and two boxes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a1"}', false);
set role authenticated;
select public.create_move_plan(
	'00000000-0000-0000-0000-0000000354a1', '2027-03-01',
	'[{"kind":"packing","due_on":"2027-02-08"}]'
) as plan \gset
insert into public.moving_box (id, plan_id, number) values
	('00000000-0000-0000-0000-00000354b001', :'plan', 1);
insert into public.moving_box (id, plan_id, number, room, contents, fragile) values
	('00000000-0000-0000-0000-00000354b002', :'plan', 2, 'Kök', 'Vattenkokare', true);
select test.assert(
	(select room is null and contents is null and not fragile and not heavy and not open_first
			and created_by = auth.uid()
		from public.moving_box where number = 1),
	'a box needs nothing but its number'
);

-- Bea takes the next number, not one that is taken.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a2"}', false);
select test.assert_raises(
	format('insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), %L, 2)', :'plan'),
	'moving_box_number_key',
	'two boxes never share a number'
);
select test.assert_raises(
	format('insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), %L, 0)', :'plan'),
	'moving_box_number_check',
	'numbers start at one'
);
insert into public.moving_box (id, plan_id, number) values
	('00000000-0000-0000-0000-00000354b003', :'plan', 3);
update public.moving_box set heavy = true, room = 'Hall' where number = 1;
select test.assert(
	(select updated_by = auth.uid() and created_by <> auth.uid() from public.moving_box where number = 1),
	'who changed it last is kept'
);
select test.assert_raises(
	'update public.moving_box set number = 9 where number = 1',
	'permission denied',
	'the number is written on the box and stays'
);
select test.assert_raises(
	$$update public.moving_box set contents = 'Pärm 19811218-9876'$$,
	'moving_box_contents_check',
	'a personal identity number is not stored'
);
select test.assert_raises(
	$$update public.moving_box set room = '19811218-9876'$$,
	'moving_box_room_check',
	'nor as a room'
);

-- Photos: the database names the files.
insert into public.moving_box_photo (id, box_id, taken_at) values
	('00000000-0000-0000-0000-00000354c001', '00000000-0000-0000-0000-00000354b001', '2999-01-01'),
	('00000000-0000-0000-0000-00000354c002', '00000000-0000-0000-0000-00000354b002', now());
select test.assert(
	(select bool_and(
			path = household_id || '/00000000-0000-0000-0000-0000000354a1/boxes/' || id || '.jpg'
			and small_path = household_id || '/00000000-0000-0000-0000-0000000354a1/boxes/' || id || '-small.jpg'
			and taken_at <= now() and uploaded_by = auth.uid())
		from public.moving_box_photo),
	'the database names the files, and no photo is from the future'
);
insert into storage.objects (bucket_id, name) select 'viewing-photos', path from public.moving_box_photo;
update public.moving_box_photo set uploaded_at = now();
select test.assert_raises(
	$$insert into public.moving_box_photo (id, box_id, path) values
		(gen_random_uuid(), '00000000-0000-0000-0000-00000354b001', 'elsewhere.jpg')$$,
	'permission denied',
	'a member cannot choose the path'
);
select test.assert_raises(
	$$insert into public.moving_box_photo (id, box_id) values (gen_random_uuid(), gen_random_uuid())$$,
	'moving_box_gone',
	'a photo needs its box'
);

-- Cleo sees nothing and can add, change or remove nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a3"}', false);
select test.assert(
	(select count(*) = 0 from public.moving_box)
		and (select count(*) = 0 from public.moving_box_photo)
		and (select count(*) = 0 from storage.objects),
	'another household sees none of it'
);
select test.assert_raises(
	format('insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), %L, 7)', :'plan'),
	'foreign key',
	'nor adds a box to the plan'
);
select test.assert_raises(
	$$insert into public.moving_box_photo (id, box_id)
		values (gen_random_uuid(), '00000000-0000-0000-0000-00000354b001')$$,
	'moving_box_gone',
	'nor a photo to a box'
);
select test.assert_raises(
	$$insert into storage.objects (bucket_id, name) select 'viewing-photos', 'someone/else.jpg'$$,
	'row-level security',
	'nor uploads a file'
);
update public.moving_box set contents = 'Något annat';
delete from public.moving_box;
delete from public.moving_box_photo;
reset role;
select test.assert(
	(select count(*) = 3 and count(*) filter (where contents = 'Något annat') = 0
		from public.moving_box where plan_id = :'plan')
		and (select count(*) = 2 from public.moving_box_photo where plan_id = :'plan'),
	'nor changes or removes one'
);

-- The export has the boxes, without saying where the files are.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000035a1"}', false);
set role authenticated;
select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select jsonb_array_length(p -> 'moving_box') = 3
			and p #>> '{moving_box,1,contents}' = 'Vattenkokare'
			and p #>> '{moving_box,2,created_by}' = 'other member'
			and jsonb_array_length(p #> '{moving_box,0,moving_box_photo}') = 1
			and not (p #> '{moving_box,0,moving_box_photo,0}' ?| array['path', 'small_path'])
		from jsonb_array_elements((:'ada'::jsonb) -> 'move_plan') p),
	'the export lists the boxes'
);

-- A removed box takes its photos, and its number is free again.
delete from public.moving_box where number = 1;
insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), :'plan', 1);
reset role;
select test.assert(
	(select count(*) = 2 from public.viewing_photo_removal
		where path like '%/boxes/00000000-0000-0000-0000-00000354c001%'),
	'a removed box queues its photo''s files'
);

-- The caps. As the owner, for the many rows.
insert into public.moving_box (id, plan_id, household_id, number)
	select gen_random_uuid(), :'plan', p.household_id, n
	from public.move_plan p, generate_series(4, 200) n where p.id = :'plan';
insert into public.moving_box_photo (id, box_id, household_id)
	select gen_random_uuid(), b.id, b.household_id
	from public.moving_box b, generate_series(1, 119)
	where b.id = '00000000-0000-0000-0000-00000354b002';
set role authenticated;
select test.assert_raises(
	format('insert into public.moving_box (id, plan_id, number) values (gen_random_uuid(), %L, 201)', :'plan'),
	'too_many_boxes',
	'a plan has room for 200 boxes'
);
select test.assert_raises(
	$$insert into public.moving_box_photo (id, box_id)
		values (gen_random_uuid(), '00000000-0000-0000-0000-00000354b002')$$,
	'too_many_photos',
	'and 120 photos'
);

-- Removing the plan removes the boxes and queues the rest of the photos.
delete from public.move_plan where id = :'plan';
reset role;
select test.assert(
	(select count(*) = 0 from public.moving_box where plan_id = :'plan')
		and (select count(*) = 242 from public.viewing_photo_removal
			where path like '%/00000000-0000-0000-0000-0000000354a1/boxes/%'),
	'the plan takes its boxes and photos with it'
);

-- So does removing the home.
set role authenticated;
select public.create_move_plan('00000000-0000-0000-0000-0000000354a1', '2027-03-01', '[]') as plan \gset
insert into public.moving_box (id, plan_id, number)
	values ('00000000-0000-0000-0000-00000354b009', :'plan', 1);
insert into public.moving_box_photo (id, box_id)
	values ('00000000-0000-0000-0000-00000354c009', '00000000-0000-0000-0000-00000354b009');
reset role;
delete from public.listing where id = '00000000-0000-0000-0000-0000000354a1';
select test.assert(
	(select count(*) = 2 from public.viewing_photo_removal
		where path like '%/boxes/00000000-0000-0000-0000-00000354c009%'),
	'and so does the home'
);
