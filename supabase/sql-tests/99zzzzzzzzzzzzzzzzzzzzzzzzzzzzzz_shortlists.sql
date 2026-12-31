-- Tests for shortlists shared by link (spec 7.3, issue #226). Lisa and Leo
-- share a household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000b91', 'lisa.list@example.com'),
	('00000000-0000-0000-0000-000000000b92', 'leo.list@example.com'),
	('00000000-0000-0000-0000-000000000b93', 'sam.list@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000b901', 'Lisahemmet'),
	('00000000-0000-0000-0000-00000000b902', 'Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000b901'
	where id in ('00000000-0000-0000-0000-000000000b91', '00000000-0000-0000-0000-000000000b92');
update public.profile set household_id = '00000000-0000-0000-0000-00000000b902'
	where id = '00000000-0000-0000-0000-000000000b93';

insert into public.listing (
	id, household_id, title, description, address, area, type, rooms, size_m2, rent_sek,
	available_from, removed_at
) values
	('00000000-0000-0000-0000-00000000b911', '00000000-0000-0000-0000-00000000b901',
		'Hemlig rubrik', 'Hemlig inklistrad text', 'Provgatan 1', 'Exempelstad', 'apartment',
		2, 55, 7500, '2027-02-01', null),
	('00000000-0000-0000-0000-00000000b912', '00000000-0000-0000-0000-00000000b901',
		null, null, 'Provgatan 2', 'Exempelstad', 'house', 4, 90, 9900, null, now()),
	('00000000-0000-0000-0000-00000000b913', '00000000-0000-0000-0000-00000000b902',
		null, null, 'Samgatan 3', 'Exempelstad', 'apartment', 1, 30, 5000, null, null);
insert into public.listing_source (listing_id, household_id, source, external_id, url, removed_at) values
	('00000000-0000-0000-0000-00000000b911', '00000000-0000-0000-0000-00000000b901',
		'facebook', 'f1', 'https://facebook.example/1', null),
	('00000000-0000-0000-0000-00000000b911', '00000000-0000-0000-0000-00000000b901',
		'qasa', 'q1', 'https://qasa.example/1', null),
	('00000000-0000-0000-0000-00000000b912', '00000000-0000-0000-0000-00000000b901',
		'qasa', 'q2', 'https://qasa.example/2', now());
insert into public.listing_image (listing_id, household_id, url, position) values
	('00000000-0000-0000-0000-00000000b911', '00000000-0000-0000-0000-00000000b901',
		'https://img.example/second.jpg', 1),
	('00000000-0000-0000-0000-00000000b911', '00000000-0000-0000-0000-00000000b901',
		'https://img.example/first.jpg', 0);

set role anon;
select test.assert_raises('select * from public.shortlist', 'permission denied', 'anon cannot read shortlists');
select test.assert_raises('select * from public.shortlist_listing', 'permission denied', 'anon cannot read their homes');
select test.assert_raises('select * from public.shortlist_view', 'permission denied', 'anon cannot read views');
select test.assert_raises(
	$$select public.create_shortlist('x', null, 14, 'sv', array['00000000-0000-0000-0000-00000000b911']::uuid[])$$,
	'permission denied', 'anon cannot make a list');
reset role;

-- Lisa makes a list.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b91"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.create_shortlist('x', null, 14, 'sv', array['00000000-0000-0000-0000-00000000b913']::uuid[])$$,
	'not_found', 'another household''s home cannot be listed');
select test.assert_raises(
	$$select public.create_shortlist('x', null, 91, 'sv', array['00000000-0000-0000-0000-00000000b911']::uuid[])$$,
	'invalid_shortlist', 'at most 90 days');
select test.assert_raises(
	$$select public.create_shortlist(' ', null, 14, 'sv', array['00000000-0000-0000-0000-00000000b911']::uuid[])$$,
	'invalid_shortlist', 'a name is required');
select test.assert_raises(
	$$select public.create_shortlist('x', null, 14, 'sv', '{}'::uuid[])$$,
	'invalid_shortlist', 'at least one home');
select test.assert_raises(
	$$insert into public.shortlist (household_id, name, expires_at)
		values ('00000000-0000-0000-0000-00000000b901', 'x', now() + interval '1 day')$$,
	'permission denied', 'lists are made by the function only');

select public.create_shortlist(
	'Till mamma', 'Hej! Vad tycker du?', 14, 'sv',
	array['00000000-0000-0000-0000-00000000b912', '00000000-0000-0000-0000-00000000b911']::uuid[]
) as list_id \gset
select token from public.shortlist where id = :'list_id' \gset
select test.assert(
	(select count(*) from public.shortlist_listing where shortlist_id = :'list_id') = 2,
	'the homes are kept with the list');
-- A member opening their own link is not counted.
select public.shared_shortlist(:'token');
select test.assert((select count(*) from public.shortlist_view) = 0, 'own views are not logged');
reset role;

set role anon;
select set_config('request.jwt.claims', '{}', false);
select public.shared_shortlist(:'token') as payload \gset
reset role;
select test.assert(
	(select :'payload'::jsonb -> 'homes' -> 0 ->> 'address') = 'Provgatan 2'
		and (select :'payload'::jsonb -> 'homes' -> 1 ->> 'address') = 'Provgatan 1',
	'the homes come in the chosen order');
select test.assert(
	(select (:'payload'::jsonb -> 'homes' -> 0 ->> 'gone')::boolean)
		and :'payload'::jsonb -> 'homes' -> 0 ->> 'url' is null,
	'a removed home is marked and has no link');
select test.assert(
	(select :'payload'::jsonb -> 'homes' -> 1 ->> 'url') = 'https://qasa.example/1'
		and :'payload'::jsonb -> 'homes' -> 1 ->> 'image' = 'https://img.example/first.jpg',
	'the ad is preferred over Facebook and the first photo is shown');
select test.assert(position('Hemlig' in :'payload') = 0, 'no title or pasted text');
select test.assert(
	(select array_agg(k order by k) from jsonb_object_keys(:'payload'::jsonb -> 'homes' -> 1) k)
		= array['address', 'area', 'available_from', 'gone', 'image', 'rent_sek', 'rooms', 'size_m2', 'type', 'url'],
	'only the named fields of a home');
select test.assert((select count(*) from public.shortlist_view) = 1, 'an outside view is logged');

-- Another household sees nothing of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b93"}', false);
set role authenticated;
select test.assert((select count(*) from public.shortlist) = 0, 'other households see no lists');
select test.assert((select count(*) from public.shortlist_listing) = 0, 'nor their homes');
select test.assert((select count(*) from public.shortlist_view) = 0, 'nor their views');
update public.shortlist set revoked_at = now();
delete from public.shortlist;
reset role;
select test.assert(
	(select revoked_at is null from public.shortlist where id = :'list_id'),
	'another household cannot revoke or delete it');

-- Leo exports it and revokes it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b92"}', false);
set role authenticated;
select public.export_my_data() -> 'shortlist' as exported \gset
select test.assert(
	jsonb_array_length(:'exported'::jsonb) = 1
		and jsonb_array_length(:'exported'::jsonb -> 0 -> 'listing_ids') = 2
		and position(:'token' in :'exported') = 0,
	'the download holds the list without its token');
update public.shortlist set revoked_at = now() where id = :'list_id';
select test.assert_raises(
	format('update public.shortlist set expires_at = now() where id = %L', :'list_id'),
	'permission denied', 'only revoking can be written');
select test.assert(public.shared_shortlist(:'token') is null, 'a revoked list shows nothing');
select test.assert(public.shared_shortlist(:'token', false) is null, 'nor to a link preview');
reset role;

-- An expired list shows nothing.
update public.shortlist set revoked_at = null, expires_at = now() - interval '1 second'
	where id = :'list_id';
select test.assert(public.shared_shortlist(:'token') is null, 'an expired list shows nothing');
select test.assert(public.shared_shortlist('nonsense') is null, 'nor does a made-up token');
