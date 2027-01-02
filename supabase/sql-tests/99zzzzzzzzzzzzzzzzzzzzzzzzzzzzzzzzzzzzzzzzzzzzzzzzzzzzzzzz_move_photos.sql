-- Tests for the photos of a move (spec 7.19, issue #436). Ida and Ian share a household, Uno
-- has his own. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4360a01', 'ida.photo@example.com'),
	('00000000-0000-0000-0000-0000e4360a02', 'ian.photo@example.com'),
	('00000000-0000-0000-0000-0000e4360a03', 'uno.photo@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4360c01', 'Idahemmet'),
	('00000000-0000-0000-0000-0000e4360c02', 'Unohemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4360c01'
	where id in ('00000000-0000-0000-0000-0000e4360a01', '00000000-0000-0000-0000-0000e4360a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4360c02'
	where id = '00000000-0000-0000-0000-0000e4360a03';

create function pg_temp.today() returns date language sql as $$
	select (now() at time zone 'Europe/Stockholm')::date;
$$;
create function pg_temp.at(p_days integer, p_clock text) returns timestamptz language sql as $$
	select (pg_temp.today() + p_days + p_clock::time) at time zone 'Europe/Stockholm';
$$;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4360b01', '00000000-0000-0000-0000-0000e4360c01', 'Exempelgatan 3', 'apartment'),
	('00000000-0000-0000-0000-0000e4360b02', '00000000-0000-0000-0000-0000e4360c02', 'Exempelgatan 4', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4360d01', '00000000-0000-0000-0000-0000e4360c01',
		'00000000-0000-0000-0000-0000e4360b01', pg_temp.today()),
	('00000000-0000-0000-0000-0000e4360d02', '00000000-0000-0000-0000-0000e4360c02',
		'00000000-0000-0000-0000-0000e4360b02', pg_temp.today());
insert into public.helper_link (id, household_id, plan_id, token, created_by, expires_at) values
	('00000000-0000-0000-0000-0000e4360e01', '00000000-0000-0000-0000-0000e4360c01',
		'00000000-0000-0000-0000-0000e4360d01', repeat('a436', 16), null, now() + interval '3 days'),
	('00000000-0000-0000-0000-0000e4360e02', '00000000-0000-0000-0000-0000e4360c02',
		'00000000-0000-0000-0000-0000e4360d02', repeat('b436', 16), null, now() + interval '3 days');

-- As the app's server asks: the browser g, the photo n.
create function pg_temp.guest(g integer) returns uuid language sql as $$
	select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid;
$$;
create function pg_temp.photo(n integer) returns uuid language sql as $$
	select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.send(g integer, n integer, p_token text default repeat('a436', 16))
returns jsonb language sql as $$
	select public.reserve_move_photo(p_token, pg_temp.guest(g), pg_temp.photo(n));
$$;

-- Only the server asks for a place.
set role anon;
select test.assert_raises('select * from public.move_photo', 'permission denied', 'anon cannot read photos');
select test.assert_raises(
	$$select public.reserve_move_photo(repeat('a436', 16), gen_random_uuid(), gen_random_uuid())$$,
	'permission denied', 'anon cannot reserve a place');
select test.assert_raises(
	$$select public.sent_move_photos(repeat('a436', 16), gen_random_uuid())$$,
	'permission denied', 'nor ask what a browser has sent');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4360a01"}', false);
select test.assert_raises(
	$$select public.reserve_move_photo(repeat('a436', 16), gen_random_uuid(), gen_random_uuid())$$,
	'permission denied', 'a member cannot either');
select test.assert_raises('select public.pending_photo_notices()', 'permission denied', 'nor see who is to be told');
select test.assert_raises('select public.prune_move_photos()', 'permission denied', 'nor clear photos away');
select test.assert_raises('select * from public.move_photo_notice', 'permission denied', 'nor see who has been told');
reset role;
select set_config('request.jwt.claims', '{}', false);

-- A friend's photo.
set role service_role;
select test.assert(
	pg_temp.send(1, 1) = jsonb_build_object(
		'path', '00000000-0000-0000-0000-0000e4360c01/00000000-0000-0000-0000-0000e4360b01/move/' || pg_temp.photo(1) || '.jpg',
		'small_path', '00000000-0000-0000-0000-0000e4360c01/00000000-0000-0000-0000-0000e4360b01/move/' || pg_temp.photo(1) || '-small.jpg',
		'done', false),
	'the database names the files');
update public.move_photo set uploaded_at = now(), taken_at = now() - interval '1 minute' where id = pg_temp.photo(1);
select test.assert((pg_temp.send(1, 1) ->> 'done')::boolean, 'sent again is the same photo');
select test.assert(
	(select from_friend and saved_at is null and uploaded_by is null and taken_at is not null
		and link_id = '00000000-0000-0000-0000-0000e4360e01' from public.move_photo where id = pg_temp.photo(1)),
	'it waits for a member to save it');
select test.assert_raises('select pg_temp.send(2, 1)', 'photos_closed', 'another browser cannot take its place');
select test.assert_raises($$select pg_temp.send(1, 1, repeat('b436', 16))$$, 'photos_closed', 'nor another link');
update public.move_photo set taken_at = now() + interval '1 day' where id = pg_temp.photo(1);
select test.assert((select taken_at is null from public.move_photo where id = pg_temp.photo(1)), 'a time ahead is no time');
update public.move_photo set taken_at = now() - interval '9 days' where id = pg_temp.photo(1);
select test.assert((select taken_at is null from public.move_photo where id = pg_temp.photo(1)), 'nor is one long before the move');

-- What a browser sees of its own, also once the link has ended.
select test.assert(public.sent_move_photos(repeat('a436', 16), pg_temp.guest(1)) = jsonb_build_array(pg_temp.photo(1)), 'the browser finds its own');
select test.assert(public.sent_move_photos(repeat('a436', 16), pg_temp.guest(2)) = '[]', 'and no other');
select test.assert(public.sent_move_photos(repeat('b436', 16), pg_temp.guest(1)) = '[]', 'nor with the link to another move');
reset role;
update public.helper_link set revoked_at = now() where id = '00000000-0000-0000-0000-0000e4360e01';
select test.assert(public.sent_move_photos(repeat('a436', 16), pg_temp.guest(1)) = jsonb_build_array(pg_temp.photo(1)), 'also when the link is turned off');
select test.assert_raises('select pg_temp.send(1, 2)', 'photos_closed', 'a link that is turned off takes none');
update public.helper_link set revoked_at = null, expires_at = now() - interval '1 second' where id = '00000000-0000-0000-0000-0000e4360e01';
select test.assert_raises('select pg_temp.send(1, 2)', 'photos_closed', 'nor does one that has ended');
update public.helper_link set expires_at = now() + interval '90 days' where id = '00000000-0000-0000-0000-0000e4360e01';
select test.assert_raises($$select pg_temp.send(1, 2, 'nothing')$$, 'photos_closed', 'nor an address that is no link');

-- From the first day of the move until two weeks after it, while the household wants them.
select test.assert((public.shared_helper_page(repeat('a436', 16), false) -> 'photos')::boolean, 'the page says that it takes photos');
update public.move_plan set move_in_on = pg_temp.today() + 1 where id = '00000000-0000-0000-0000-0000e4360d01';
select test.assert(not (public.shared_helper_page(repeat('a436', 16), false) -> 'photos')::boolean, 'not before the move');
select test.assert_raises('select pg_temp.send(1, 2)', 'photos_closed', 'also when asked directly');
insert into public.move_part (plan_id, household_id, kind, day) values
	('00000000-0000-0000-0000-0000e4360d01', '00000000-0000-0000-0000-0000e4360c01', 'out', pg_temp.today());
select test.assert((public.shared_helper_page(repeat('a436', 16), false) -> 'photos')::boolean, 'the first part begins the move');
select test.assert(public.shared_helper_page(repeat('a436', 16), false) ->> 'moved' = 'false', 'and it is not over');
delete from public.move_part where plan_id = '00000000-0000-0000-0000-0000e4360d01';
update public.move_plan set move_in_on = pg_temp.today() - 15 where id = '00000000-0000-0000-0000-0000e4360d01';
select test.assert_raises('select pg_temp.send(1, 2)', 'photos_closed', 'two weeks after it is too late');
select test.assert(public.shared_helper_page(repeat('a436', 16), false) ->> 'moved' = 'true', 'the page says that the move is over');
update public.move_plan set move_in_on = pg_temp.today() where id = '00000000-0000-0000-0000-0000e4360d01';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4360a01"}', false);
select public.set_move_invite('00000000-0000-0000-0000-0000e4360b01', 'now', '7', 'coming', false, 14, false);
select public.set_move_invite('00000000-0000-0000-0000-0000e4360b01', 'now', '3', 'coming', false, 14);
select test.assert((select not photos and show_addresses = '3' from public.move_invite), 'the app before this keeps the choice');
reset role;
select set_config('request.jwt.claims', '{}', false);
select test.assert_raises('select pg_temp.send(1, 2)', 'photos_closed', 'the household can turn photos off');
select test.assert(public.shared_helper_page(repeat('a436', 16), false) ->> 'photos' = 'false', 'and the page says so');
update public.move_invite set photos = true where plan_id = '00000000-0000-0000-0000-0000e4360d01';

-- The limits: per browser, per link and hour, and per move.
select count(pg_temp.send(1, n)) from generate_series(2, 30) n;
select test.assert_raises('select pg_temp.send(1, 31)', 'too_many_photos', '30 from a browser');
select test.assert((pg_temp.send(1, 30) ->> 'done') = 'false', 'one sent again still has its place');
select count(pg_temp.send(2, 100 + n)) from generate_series(1, 30) n;
select count(pg_temp.send(3, 200 + n)) from generate_series(1, 30) n;
select count(pg_temp.send(4, 300 + n)) from generate_series(1, 10) n;
select test.assert_raises('select pg_temp.send(5, 400)', 'photos_busy', '100 through a link in an hour');
delete from public.move_photo where id = pg_temp.photo(301);
select test.assert_raises('select pg_temp.send(5, 400)', 'photos_busy', 'also when some have been removed');
update public.helper_link set photos_since = now() - interval '61 minutes' where id = '00000000-0000-0000-0000-0000e4360e01';
select count(pg_temp.send(5, 400 + n)) from generate_series(1, 30) n;
select count(pg_temp.send(6, 500 + n)) from generate_series(1, 21) n;
select test.assert_raises('select pg_temp.send(7, 600)', 'too_many_photos', '150 from friends in a move');
select test.assert(
	(select photos_sent = 51 from public.helper_link where id = '00000000-0000-0000-0000-0000e4360e01'),
	'what was refused is not counted');

-- The members.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4360a01"}', false);
select test.assert((select count(*) = 150 from (select id, from_friend from public.move_photo) p), 'the household sees them');
select test.assert_raises('select guest_id from public.move_photo', 'permission denied', 'but not whose browser it was');
insert into public.move_photo (id, plan_id, taken_at) values
	(pg_temp.photo(1000), '00000000-0000-0000-0000-0000e4360d01', now());
select test.assert(
	(select saved_at is not null and not from_friend and uploaded_by = '00000000-0000-0000-0000-0000e4360a01'
		from public.move_photo where id = pg_temp.photo(1000)),
	'a member''s own is saved, and has room though the friends have filled theirs');
select test.assert_raises(
	$$insert into public.move_photo (id, plan_id, guest_id) values (gen_random_uuid(), '00000000-0000-0000-0000-0000e4360d01', gen_random_uuid())$$,
	'permission denied', 'a member cannot pass for a friend');
select test.assert_raises(
	$$insert into public.move_photo (id, plan_id) values (gen_random_uuid(), '00000000-0000-0000-0000-0000e4360d02')$$,
	'not_found', 'nor add to another household''s move');
select test.assert_raises(
	$$insert into public.move_photo (id, plan_id) select gen_random_uuid(), '00000000-0000-0000-0000-0000e4360d01' from generate_series(1, 50)$$,
	'too_many_photos', '50 of their own');
insert into storage.objects (bucket_id, name) select 'viewing-photos', path from public.move_photo where id = pg_temp.photo(1000);
select test.assert((select count(*) = 1 from storage.objects where name like '%/move/%'), 'and its file');
select test.assert_raises(
	$$insert into storage.objects (bucket_id, name) values ('viewing-photos', 'someone/else/move/x.jpg')$$,
	'row-level security', 'but no other');
update public.move_photo set saved_at = now() where id = pg_temp.photo(1);
select test.assert(
	public.export_my_data() #> '{move_plan,0,move_photo,0}' ->> 'id' = pg_temp.photo(1)::text
		and public.export_my_data()::text not like '%guest_id%',
	'the download has the photos, and nobody''s browser');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4360a03"}', false);
select test.assert((select count(*) = 0 from (select id from public.move_photo) p), 'another household sees none');
update public.move_photo set saved_at = now() where id = pg_temp.photo(2);
delete from public.move_photo where id = pg_temp.photo(2);
select test.assert((select count(*) = 0 from storage.objects where name like '%/move/%'), 'nor a file');
reset role;
select set_config('request.jwt.claims', '{}', false);
select test.assert((select saved_at is null from public.move_photo where id = pg_temp.photo(2)), 'and changes none');

-- One notice, the evening after the move.
create function pg_temp.told(p_days integer, p_clock text) returns jsonb language sql as $$
	select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(public.pending_photo_notices(pg_temp.at(p_days, p_clock))) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4360d01';
$$;
select test.assert(pg_temp.told(1, '20:00') = '[]', 'nothing to look at until a photo has arrived');
update public.move_photo set uploaded_at = now() where id in (pg_temp.photo(2), pg_temp.photo(3));
select test.assert(pg_temp.told(0, '20:00') = '[]' and pg_temp.told(1, '16:59') = '[]', 'not on the day itself');
select test.assert(
	jsonb_array_length(pg_temp.told(1, '17:00')) = 2 and pg_temp.told(1, '17:00') #>> '{0,count}' = '2',
	'both hear how many there are to look at');
insert into public.move_photo_notice (plan_id, user_id, day) values
	('00000000-0000-0000-0000-0000e4360d01', '00000000-0000-0000-0000-0000e4360a01', pg_temp.today());
select test.assert(jsonb_array_length(pg_temp.told(3, '17:00')) = 1, 'once each');

-- What nobody saved goes 30 days after the move, files included.
update public.move_plan set move_in_on = pg_temp.today() - 30 where id = '00000000-0000-0000-0000-0000e4360d01';
select test.assert(public.prune_move_photos() = 0, 'on the thirtieth day they are there');
update public.move_plan set move_in_on = pg_temp.today() - 31 where id = '00000000-0000-0000-0000-0000e4360d01';
select test.assert(public.prune_move_photos() = 149, 'and then they are not');
select test.assert((select count(*) = 2 from public.move_photo), 'the saved one and the member''s own stay');
select test.assert((select count(*) >= 298 from public.viewing_photo_removal where path like '%/move/%'), 'two files each are queued');

-- A deleted link leaves the photo to its browser; the plan takes the rest with it.
delete from public.helper_link where id = '00000000-0000-0000-0000-0000e4360e01';
select test.assert(public.sent_move_photos(repeat('a436', 16), pg_temp.guest(1)) = jsonb_build_array(pg_temp.photo(1)), 'a deleted link still shows a browser its own');
delete from public.move_plan where id = '00000000-0000-0000-0000-0000e4360d01';
select test.assert((select count(*) = 0 from public.move_photo), 'the plan takes its photos with it');
select test.assert(
	(select count(*) = 1 from public.viewing_photo_removal where path like '%/move/' || pg_temp.photo(1000) || '.jpg'),
	'and queues their files');

delete from public.household where id in ('00000000-0000-0000-0000-0000e4360c01', '00000000-0000-0000-0000-0000e4360c02');
delete from auth.users where id in ('00000000-0000-0000-0000-0000e4360a01', '00000000-0000-0000-0000-0000e4360a02', '00000000-0000-0000-0000-0000e4360a03');
