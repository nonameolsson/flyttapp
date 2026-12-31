-- Tests for choosing what one home's shared page shows (spec 7.3). Ture and Tilda
-- share a household, Ulf has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000d71', 'ture.home@example.com'),
	('00000000-0000-0000-0000-000000000d73', 'ulf.home@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000d701', 'Turehemmet'),
	('00000000-0000-0000-0000-00000000d702', 'Ulfhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000d701'
	where id = '00000000-0000-0000-0000-000000000d71';
update public.profile set household_id = '00000000-0000-0000-0000-00000000d702'
	where id = '00000000-0000-0000-0000-000000000d73';
insert into public.listing (
	id, household_id, description, address, type, rent_sek, contract_type, balcony, available_from
) values
	('00000000-0000-0000-0000-00000000d711', '00000000-0000-0000-0000-00000000d701',
		'Annonsens text', 'Delgatan 1', 'apartment', 7500, 'first_hand', true, '2027-02-01'),
	('00000000-0000-0000-0000-00000000d712', '00000000-0000-0000-0000-00000000d701',
		null, 'Delgatan 2', 'apartment', 7500, 'unknown', null, null),
	('00000000-0000-0000-0000-00000000d713', '00000000-0000-0000-0000-00000000d702',
		null, 'Ulfgatan 3', 'apartment', 5000, 'unknown', null, null);
insert into public.listing_source (listing_id, household_id, source, external_id, url) values
	('00000000-0000-0000-0000-00000000d711', '00000000-0000-0000-0000-00000000d701',
		'qasa', 'q-d71', 'https://example.com/ad');
insert into public.listing_image (listing_id, household_id, url, position) values
	('00000000-0000-0000-0000-00000000d711', '00000000-0000-0000-0000-00000000d701',
		'https://img.example/1.jpg', 0);
insert into public.listing_note (id, listing_id, household_id, body, created_at) values
	('00000000-0000-0000-0000-00000000d7a1', '00000000-0000-0000-0000-00000000d711',
		'00000000-0000-0000-0000-00000000d701', 'Fint ljus', '2026-12-01'),
	('00000000-0000-0000-0000-00000000d7a2', '00000000-0000-0000-0000-00000000d711',
		'00000000-0000-0000-0000-00000000d701', 'Hemlig anteckning', '2026-12-02'),
	('00000000-0000-0000-0000-00000000d7a3', '00000000-0000-0000-0000-00000000d712',
		'00000000-0000-0000-0000-00000000d701', 'Hemlig om en annan bostad', '2026-12-02'),
	('00000000-0000-0000-0000-00000000d7a4', '00000000-0000-0000-0000-00000000d713',
		'00000000-0000-0000-0000-00000000d702', 'Hemlig hos Ulf', '2026-12-02');
insert into public.viewing_photo (id, listing_id, household_id, uploaded_at) values
	('00000000-0000-0000-0000-00000000d7b1', '00000000-0000-0000-0000-00000000d711',
		'00000000-0000-0000-0000-00000000d701', now()),
	('00000000-0000-0000-0000-00000000d7b2', '00000000-0000-0000-0000-00000000d711',
		'00000000-0000-0000-0000-00000000d701', now()),
	('00000000-0000-0000-0000-00000000d7b3', '00000000-0000-0000-0000-00000000d711',
		'00000000-0000-0000-0000-00000000d701', null),
	('00000000-0000-0000-0000-00000000d7b4', '00000000-0000-0000-0000-00000000d713',
		'00000000-0000-0000-0000-00000000d702', now());

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d71"}', false);
set role authenticated;
select public.share_home('00000000-0000-0000-0000-00000000d711', 'Delgatan 1', 'sv', 30) as token \gset
select public.shared_shortlist(:'token', false) -> 'homes' -> 0 as home \gset
select test.assert(
	:'home'::jsonb -> 'whole' -> 'own_photos' = '[]' and :'home'::jsonb -> 'whole' -> 'notes' = '[]'
		and position('Hemlig' in :'home') = 0,
	'a new link shows nothing of the household''s own');
select test.assert(
	:'home'::jsonb ->> 'url' = 'https://example.com/ad'
		and :'home'::jsonb -> 'whole' ->> 'description' = 'Annonsens text',
	'and all of the ad');

-- Picked: one note and one photo of the home, and some that are not its own.
update public.shortlist set
	note_ids = array['00000000-0000-0000-0000-00000000d7a1', '00000000-0000-0000-0000-00000000d7a3',
		'00000000-0000-0000-0000-00000000d7a4']::uuid[],
	photo_ids = array['00000000-0000-0000-0000-00000000d7b1', '00000000-0000-0000-0000-00000000d7b3',
		'00000000-0000-0000-0000-00000000d7b4']::uuid[]
	where token = :'token';
select test.assert_raises(
	$$update public.shortlist set parts = array['score']$$,
	'violates check constraint', 'only known parts');
reset role;

set role anon;
select public.shared_shortlist(:'token', false) -> 'homes' -> 0 as home \gset
select test.assert(
	:'home'::jsonb -> 'whole' -> 'notes' = '["Fint ljus"]',
	'only the picked note, and none of another home or household');
select test.assert(
	:'home'::jsonb -> 'whole' -> 'own_photos' = '["00000000-0000-0000-0000-00000000d7b1"]',
	'only the picked photo that has arrived, and none of another household');
select test.assert_raises(
	$$select * from public.shared_home_photo('x', '00000000-0000-0000-0000-00000000d7b1')$$,
	'permission denied', 'only the server asks where a photo is');
reset role;

set role service_role;
select test.assert(
	(select path like '%00000000d7b1.jpg' and small_path like '%-small.jpg'
		from public.shared_home_photo(:'token', '00000000-0000-0000-0000-00000000d7b1')),
	'a picked photo is found');
select test.assert(
	not exists (
		select 1 from unnest(array['00000000-0000-0000-0000-00000000d7b2',
			'00000000-0000-0000-0000-00000000d7b3', '00000000-0000-0000-0000-00000000d7b4']::uuid[]) id,
			public.shared_home_photo(:'token', id)
	),
	'a photo not picked, not there yet or of another household is not');
reset role;

-- Nothing of the ad but what is always there.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d71"}', false);
set role authenticated;
update public.shortlist set parts = '{}' where token = :'token';
select public.shared_shortlist(:'token', false) -> 'homes' -> 0 as home \gset
select test.assert(
	:'home'::jsonb ->> 'address' = 'Delgatan 1' and (:'home'::jsonb ->> 'rent_sek')::int = 7500
		and :'home'::jsonb ->> 'image' is null and :'home'::jsonb ->> 'url' is null
		and :'home'::jsonb ->> 'available_from' is null
		and jsonb_strip_nulls(:'home'::jsonb -> 'whole') = jsonb_build_object(
			'parts', '[]'::jsonb, 'images', '[]'::jsonb, 'contract_type', 'unknown',
			'notes', '["Fint ljus"]'::jsonb,
			'own_photos', '["00000000-0000-0000-0000-00000000d7b1"]'::jsonb),
	'parts that are not chosen are not given out');

-- A list of several homes has no choices.
select public.create_shortlist('Lista', null, 14, 'sv',
	array['00000000-0000-0000-0000-00000000d711']::uuid[]) as list_id \gset
update public.shortlist set parts = '{}',
	note_ids = array['00000000-0000-0000-0000-00000000d7a1']::uuid[],
	photo_ids = array['00000000-0000-0000-0000-00000000d7b1']::uuid[] where id = :'list_id';
select token as list_token from public.shortlist where id = :'list_id' \gset
select test.assert(
	(select h ->> 'url' = 'https://example.com/ad' and not h ? 'whole' and h::text not like '%Fint%'
		from (select public.shared_shortlist(:'list_token', false) -> 'homes' -> 0 as h) x),
	'a list shows what it always has');
reset role;
set role service_role;
select test.assert(
	not exists (select 1
		from public.shared_home_photo(:'list_token', '00000000-0000-0000-0000-00000000d7b1')),
	'and gives out no photo');
reset role;

-- Another household, and a link turned off.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d73"}', false);
set role authenticated;
update public.shortlist set parts = '{ad}' where token = :'token';
reset role;
select test.assert(
	(select parts = '{}' from public.shortlist where token = :'token'),
	'another household cannot change what a link shows');
update public.shortlist set revoked_at = now() where token = :'token';
set role service_role;
select test.assert(
	not exists (select 1
		from public.shared_home_photo(:'token', '00000000-0000-0000-0000-00000000d7b1')),
	'a link that is turned off gives out no photo');
reset role;
