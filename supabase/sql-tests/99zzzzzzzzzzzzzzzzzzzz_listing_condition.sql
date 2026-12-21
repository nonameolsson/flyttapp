-- Tests for the AI rating of a home's condition (issue #18). Ture has a
-- household, Ylva another. Uses its own made-up people and listings so
-- earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000001801', 'ture18@example.com'),
	('00000000-0000-0000-0000-000000001802', 'ylva18@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001801"}', false);
set role authenticated;
select public.create_household('Tures hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001802"}', false);
select public.create_household('Ylvas hushåll');
reset role;

insert into public.listing (id, household_id, title, description, type, removed_at) values
	('00000000-0000-0000-0000-000000018a01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000001801'),
		'Tvåa', 'Ljus', 'apartment', null),
	('00000000-0000-0000-0000-000000018a02',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000001802'),
		'Hus', 'Stort hus', 'house', null),
	-- No text, and a removed one: nothing to rate.
	('00000000-0000-0000-0000-000000018a03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000001802'),
		'Bara rubrik', null, 'other', null),
	('00000000-0000-0000-0000-000000018a04',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000001802'),
		'Borta', 'Uthyrd', 'other', now());

insert into public.listing_image (listing_id, household_id, url, position)
select '00000000-0000-0000-0000-000000018a01',
	(select household_id from public.profile where id = '00000000-0000-0000-0000-000000001801'),
	'https://example.com/' || n || '.jpg', n
from generate_series(5, 0, -1) as n;

-- Only the server may list pending listings or write ratings.
set role authenticated;
select test.assert_raises(
	'select * from public.pending_listing_conditions()', 'permission denied',
	'members cannot list listings to rate'
);
select test.assert_raises(
	$$insert into public.listing_condition
			(listing_id, text_hash, photos_hash, level, reason_sv, reason_en, model)
		values ('00000000-0000-0000-0000-000000018a02', md5('x'), md5(''), 'good', 'a', 'b', 'm')$$,
	'permission denied',
	'members cannot write ratings'
);
reset role;
set role anon;
select test.assert_raises(
	'select * from public.listing_condition', 'permission denied', 'anon cannot read ratings'
);
reset role;

set role service_role;
select test.assert(
	(select array_agg(id order by id) from public.pending_listing_conditions(200)
		where id::text like '00000000-0000-0000-0000-000000018a%')
		= array['00000000-0000-0000-0000-000000018a01',
			'00000000-0000-0000-0000-000000018a02']::uuid[],
	'live listings with text and no rating are pending'
);
select test.assert(
	(select photos from public.pending_listing_conditions(200, 2)
		where id = '00000000-0000-0000-0000-000000018a01')
		= array['https://example.com/0.jpg', 'https://example.com/1.jpg'],
	'the first photos come in the listing''s order'
);

insert into public.listing_condition
	(listing_id, text_hash, photos_hash, level, reason_sv, reason_en, model)
select id, text_hash, photos_hash, 'good', 'Nytt kök', 'New kitchen', 'test-model'
from public.pending_listing_conditions(200)
where id::text like '00000000-0000-0000-0000-000000018a%';

select test.assert(
	not exists (select 1 from public.pending_listing_conditions(200)
		where id::text like '00000000-0000-0000-0000-000000018a%'),
	'rated listings are not pending'
);
select test.assert_raises(
	$$update public.listing_condition set level = 'great'$$,
	'listing_condition_level_check',
	'only the known levels are saved'
);
reset role;

-- A photo beyond the ones that are read changes nothing; one of them does.
delete from public.listing_image
	where listing_id = '00000000-0000-0000-0000-000000018a01' and position = 5;
select test.assert(
	not exists (select 1 from public.pending_listing_conditions(200)
		where id = '00000000-0000-0000-0000-000000018a01'),
	'a later photo does not make the rating stale'
);
delete from public.listing_image
	where listing_id = '00000000-0000-0000-0000-000000018a01' and position = 0;
update public.listing set description = 'Nyrenoverat hus'
	where id = '00000000-0000-0000-0000-000000018a02';
select test.assert(
	(select count(*) from public.pending_listing_conditions(200)
		where id::text like '00000000-0000-0000-0000-000000018a%') = 2,
	'changed photos or text make a listing pending again'
);

-- Members read their own household's ratings only.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000001801"}', false);
set role authenticated;
select test.assert(
	(select array_agg(listing_id) from public.listing_condition)
		= array['00000000-0000-0000-0000-000000018a01']::uuid[],
	'Ture sees only the rating of Ture''s listing'
);
reset role;

-- The hourly run records the stage.
insert into public.job_run (run_id, stage, started_at, finished_at, counts)
	values (gen_random_uuid(), 'conditions', now(), now(), '{"made": 1}');

-- A deleted listing takes its rating with it.
delete from public.listing where id = '00000000-0000-0000-0000-000000018a01';
select test.assert(
	not exists (select 1 from public.listing_condition
		where listing_id = '00000000-0000-0000-0000-000000018a01'),
	'a rating goes with its listing'
);
