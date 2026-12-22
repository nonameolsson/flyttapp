-- Tests for the photos of a viewing (issue #193, spec 7.15). Ada and Bea
-- share a household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000019b1', 'ada.photos@example.com'),
	('00000000-0000-0000-0000-0000000019b2', 'bea.photos@example.com'),
	('00000000-0000-0000-0000-0000000019b3', 'cleo.photos@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b1"}', false);
select public.create_household('Adas hushåll');
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019b1')
	where id = '00000000-0000-0000-0000-0000000019b2';

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000193b1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019b1'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000000193b2',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019b1'),
		'Påhittade gatan 2', 'apartment'),
	('00000000-0000-0000-0000-0000000193b3',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019b3'),
		'Annan gata 3', 'house');

select test.assert(
	(select not public and allowed_mime_types = array['image/jpeg'] from storage.buckets
		where id = 'viewing-photos'),
	'the bucket is private and takes JPEG only'
);

set role anon;
select test.assert_raises(
	'select * from public.viewing_photo', 'permission denied', 'anon cannot read viewing photos'
);
reset role;

-- Ada adds a photo: the row first, then its file.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b1"}', false);
set role authenticated;
select test.assert_raises(
	$$insert into storage.objects (bucket_id, name) values ('viewing-photos', 'no/row.jpg')$$,
	'row-level security',
	'a file without a row is refused'
);
insert into public.viewing_photo (id, listing_id, item) values
	('00000000-0000-0000-0000-00000019b001', '00000000-0000-0000-0000-0000000193b1', 'damp');
select test.assert_raises(
	$$insert into public.viewing_photo (id, listing_id, item) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000193b1', '19811218-9876')$$,
	'viewing_photo_item_check',
	'a personal identity number is not stored as what a photo shows'
);
select test.assert(
	(select path = household_id || '/' || listing_id || '/' || id || '.jpg'
			and small_path = household_id || '/' || listing_id || '/' || id || '-small.jpg'
			and uploaded_by = auth.uid() and uploaded_at is null
		from public.viewing_photo),
	'the database names the files and the member'
);
insert into storage.objects (bucket_id, name) select 'viewing-photos', path from public.viewing_photo;
insert into storage.objects (bucket_id, name) select 'viewing-photos', small_path from public.viewing_photo;
update public.viewing_photo set uploaded_at = now();
select test.assert_raises(
	$$insert into public.viewing_photo (id, listing_id, path) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000193b1', 'elsewhere.jpg')$$,
	'permission denied',
	'a member cannot choose the path'
);
select test.assert_raises(
	$$insert into public.viewing_photo (id, listing_id) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000193b3')$$,
	'listing_not_in_household',
	'a listing of another household takes no photos here'
);
select test.assert_raises(
	'select * from public.viewing_photo_removal', 'permission denied',
	'members do not see the files to remove'
);

-- Bea sees the photo and its file; Cleo sees neither and removes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b2"}', false);
select test.assert(
	(select count(*) = 1 from public.viewing_photo) and (select count(*) = 2 from storage.objects),
	'the other member sees the photo in both sizes'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b3"}', false);
select test.assert(
	(select count(*) = 0 from public.viewing_photo) and (select count(*) = 0 from storage.objects),
	'another household sees neither row nor file'
);
delete from public.viewing_photo;
select test.assert_raises(
	$$insert into storage.objects (bucket_id, name)
		select 'viewing-photos', '00000000-0000-0000-0000-0000000193b1/x.jpg'$$,
	'row-level security',
	'another household uploads nothing'
);

-- The export says when and by whom, not where the file is.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019b2"}', false);
select public.export_my_data()::jsonb as bea \gset
select test.assert(
	(select jsonb_array_length(l -> 'viewing_photo') = 1
			and l -> 'viewing_photo' -> 0 ->> 'uploaded_by' = 'other member'
			and l -> 'viewing_photo' -> 0 ->> 'item' = 'damp'
			and not (l -> 'viewing_photo' -> 0 ?| array['path', 'small_path'])
		from jsonb_array_elements((:'bea'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-0000000193b1'),
	'the export lists the photo'
);

-- Forty photos per listing.
insert into public.viewing_photo (id, listing_id)
select gen_random_uuid(), '00000000-0000-0000-0000-0000000193b2' from generate_series(1, 40);
select test.assert_raises(
	$$insert into public.viewing_photo (id, listing_id) values
		(gen_random_uuid(), '00000000-0000-0000-0000-0000000193b2')$$,
	'too_many_photos',
	'the forty-first photo is refused'
);

-- Whatever removes a row queues its file.
delete from public.viewing_photo where id = '00000000-0000-0000-0000-00000019b001';
reset role;
select test.assert(
	(select count(*) = 2 from public.viewing_photo_removal
		where path like '%/00000000-0000-0000-0000-00000019b001%.jpg'),
	'removing a photo queues both its files'
);
set role authenticated;
insert into public.viewing_photo (id, listing_id) values
	('00000000-0000-0000-0000-00000019b001', '00000000-0000-0000-0000-0000000193b1');
reset role;
select test.assert(
	(select count(*) = 0 from public.viewing_photo_removal), 'sent again, its files are kept'
);
delete from public.listing where id = '00000000-0000-0000-0000-0000000193b2';
select test.assert(
	(select count(*) = 80 from public.viewing_photo_removal), 'a removed listing queues its photos'
);
select set_config('request.jwt.claims', '{}', false);
delete from public.household
	where id = (select household_id from public.listing where id = '00000000-0000-0000-0000-0000000193b1');
select test.assert(
	(select count(*) = 82 from public.viewing_photo_removal), 'a removed household queues its photos'
);

-- The server reads and clears the queue.
set role service_role;
delete from public.viewing_photo_removal;
select test.assert((select count(*) = 0 from public.viewing_photo_removal), 'the queue is cleared');
reset role;
