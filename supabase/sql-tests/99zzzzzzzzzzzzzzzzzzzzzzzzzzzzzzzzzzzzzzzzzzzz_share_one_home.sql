-- Tests for one home's page shared by link (spec 7.3). Lina and Lars share a
-- household, Siv has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000bb1', 'lina.home@example.com'),
	('00000000-0000-0000-0000-000000000bb2', 'lars.home@example.com'),
	('00000000-0000-0000-0000-000000000bb3', 'siv.home@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000bb01', 'Linahemmet'),
	('00000000-0000-0000-0000-00000000bb02', 'Sivhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000bb01'
	where id in ('00000000-0000-0000-0000-000000000bb1', '00000000-0000-0000-0000-000000000bb2');
update public.profile set household_id = '00000000-0000-0000-0000-00000000bb02'
	where id = '00000000-0000-0000-0000-000000000bb3';
insert into public.listing (
	id, household_id, title, description, address, area, type, rooms, size_m2, rent_sek,
	contract_type, build_year, created_by
) values
	('00000000-0000-0000-0000-00000000bb11', '00000000-0000-0000-0000-00000000bb01',
		'Hemlig rubrik', 'Annonsens text', 'Delgatan 1', 'Exempelstad', 'apartment', 2, 55, 7500,
		'first_hand', 1968, null),
	('00000000-0000-0000-0000-00000000bb12', '00000000-0000-0000-0000-00000000bb01',
		'Hemlig rubrik', 'Hemlig inklistrad text', 'Delgatan 2', 'Exempelstad', 'apartment', 2, 55, 7500,
		'unknown', null, '00000000-0000-0000-0000-000000000bb1'),
	('00000000-0000-0000-0000-00000000bb13', '00000000-0000-0000-0000-00000000bb02',
		null, null, 'Sivgatan 3', 'Exempelstad', 'apartment', 1, 30, 5000, 'unknown', null, null);
insert into public.listing_source (listing_id, household_id, source, external_id, url) values
	('00000000-0000-0000-0000-00000000bb12', '00000000-0000-0000-0000-00000000bb01',
		'manual', 'm1', null);
insert into public.listing_image (listing_id, household_id, url, position) values
	('00000000-0000-0000-0000-00000000bb11', '00000000-0000-0000-0000-00000000bb01',
		'https://img.example/2.jpg', 1),
	('00000000-0000-0000-0000-00000000bb11', '00000000-0000-0000-0000-00000000bb01',
		'https://img.example/1.jpg', 0);
insert into public.listing_note (listing_id, household_id, author_id, body) values
	('00000000-0000-0000-0000-00000000bb11', '00000000-0000-0000-0000-00000000bb01',
		'00000000-0000-0000-0000-000000000bb1', 'Hemlig anteckning');

set role anon;
select test.assert_raises(
	$$select public.share_home('00000000-0000-0000-0000-00000000bb11', 'x', 'sv', 30)$$,
	'permission denied', 'anon cannot share a home');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000bb1"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.share_home('00000000-0000-0000-0000-00000000bb13', 'x', 'sv', 30)$$,
	'not_found', 'another household''s home cannot be shared');
select test.assert_raises(
	$$select public.share_home('00000000-0000-0000-0000-00000000bb11', 'x', 'sv', 91)$$,
	'invalid_shortlist', 'at most 90 days');
select public.share_home('00000000-0000-0000-0000-00000000bb11', 'Delgatan 1', 'sv', 30) as token \gset
select public.share_home('00000000-0000-0000-0000-00000000bb12', 'Delgatan 2', 'sv', 30) as pasted \gset
reset role;

-- The other member shares the same home later: the same link, valid for longer.
update public.shortlist set expires_at = now() + interval '1 day' where token = :'token';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000bb2"}', false);
set role authenticated;
select test.assert(
	public.share_home('00000000-0000-0000-0000-00000000bb11', 'Delgatan 1', 'sv', 30) = :'token',
	'a link that works is used again');
select test.assert(
	(select expires_at > now() + interval '29 days' from public.shortlist where token = :'token'),
	'and lasts as long as a new one');
select test.assert(
	public.share_home('00000000-0000-0000-0000-00000000bb11', 'Delgatan 1', 'en', 30) <> :'token',
	'another language gets a page of its own');
select public.create_shortlist('Lista', null, 14, 'sv',
	array['00000000-0000-0000-0000-00000000bb11']::uuid[]) as list_id \gset
select token as list_token from public.shortlist where id = :'list_id' \gset
reset role;

select set_config('request.jwt.claims', '{}', false);
set role anon;
select public.shared_shortlist(:'token') as payload \gset
select public.shared_shortlist(:'pasted') as pasted_payload \gset
select public.shared_shortlist(:'list_token') as list_payload \gset
reset role;
select test.assert(
	:'payload'::jsonb -> 'homes' -> 0 -> 'whole' -> 'images'
		= '["https://img.example/1.jpg", "https://img.example/2.jpg"]'::jsonb
		and :'payload'::jsonb -> 'homes' -> 0 -> 'whole' ->> 'description' = 'Annonsens text',
	'the page has every photo and the ad''s text');
select test.assert(
	(select array_agg(k order by k) from jsonb_object_keys(:'payload'::jsonb -> 'homes' -> 0 -> 'whole') k)
		= array['available_to', 'balcony', 'build_year', 'closes_at', 'contract_type', 'description',
			'furnished', 'garden', 'images', 'notes', 'own_photos', 'parts', 'renovation_year',
			'utilities_sek'],
	'only the named fields');
select test.assert(
	position('Hemlig' in :'payload') = 0 and position('Hemlig' in :'pasted_payload') = 0,
	'never a title, a note or a pasted text');
select test.assert(
	not (:'list_payload'::jsonb -> 'homes' -> 0) ? 'whole',
	'a list of one home shows no more than before');

update public.listing set created_by = null where id = '00000000-0000-0000-0000-00000000bb12';
select test.assert(
	position('Hemlig' in public.shared_shortlist(:'pasted', false)::text) = 0,
	'nor when the member who pasted it has deleted their account');

-- A greeting is added after the link is made, by the household only.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000bb3"}', false);
set role authenticated;
update public.shortlist set greeting = 'Inte er' where token = :'token';
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000bb2"}', false);
set role authenticated;
select test.assert(
	(select greeting is null from public.shortlist where token = :'token'),
	'another household cannot write the greeting');
update public.shortlist set greeting = 'Vad tycker du?' where token = :'token';
select test.assert_raises(
	$$update public.shortlist set whole_home = false$$,
	'permission denied', 'nothing else about a link can be changed');
reset role;
select test.assert(
	public.shared_shortlist(:'token', false) ->> 'greeting' = 'Vad tycker du?',
	'the page shows the greeting');

-- A revoked link is not used again.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000bb1"}', false);
set role authenticated;
update public.shortlist set revoked_at = now() where token = :'token';
select test.assert(public.shared_shortlist(:'token') is null, 'a revoked link shows nothing');
select test.assert(
	public.share_home('00000000-0000-0000-0000-00000000bb11', 'Delgatan 1', 'sv', 30) <> :'token',
	'and sharing again makes a new one');
update public.shortlist set revoked_at = null, greeting = 'Igen' where token = :'token';
select test.assert(
	(select revoked_at is not null and greeting = 'Vad tycker du?'
		from public.shortlist where token = :'token'),
	'a revoked link is neither turned on again nor changed');
reset role;
