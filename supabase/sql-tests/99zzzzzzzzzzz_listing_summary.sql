-- Tests for the AI summary of a listing (issue #55). Dag has a household,
-- Eli another. Uses its own made-up people and listings so earlier files
-- stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000701', 'dag@example.com'),
	('00000000-0000-0000-0000-000000000702', 'eli@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701"}', false);
set role authenticated;
select public.create_household('Dags hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000702"}', false);
select public.create_household('Elis hushåll');
reset role;

insert into public.listing (id, household_id, title, description, type) values
	('00000000-0000-0000-0000-00000000a701',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000701'),
		'Tvåa', 'Ljus', 'apartment'),
	('00000000-0000-0000-0000-00000000a702',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000701'),
		'Etta', 'Ingen text om kontraktet', 'apartment'),
	('00000000-0000-0000-0000-00000000a703',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000702'),
		'Hus', 'Stort hus', 'house'),
	-- No text: nothing to summarise.
	('00000000-0000-0000-0000-00000000a704',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000702'),
		'Bara rubrik', null, 'other');

-- The hash is the same as textHash() in src/lib/server/listing-summary.ts
-- (its spec checks the same value).
select test.assert(
	public.listing_text_hash('Tvåa', 'Ljus') = '153fc043f04ec1c51c9eee01e58f958a',
	'listing_text_hash() matches the app'
);

-- Only the server may list pending listings or write summaries.
set role authenticated;
select test.assert_raises(
	'select * from public.pending_listing_summaries()', 'permission denied',
	'members cannot list pending summaries'
);
select test.assert_raises(
	$$insert into public.listing_summary (listing_id, text_hash, summary_sv, summary_en, model)
		values ('00000000-0000-0000-0000-00000000a701', md5('x'), 'Tvåa', 'Flat', 'm')$$,
	'permission denied',
	'members cannot write summaries'
);
reset role;
set role anon;
select test.assert_raises(
	'select * from public.listing_summary', 'permission denied', 'anon cannot read summaries'
);
reset role;

set role service_role;
select test.assert(
	(select array_agg(id order by id) from public.pending_listing_summaries(200)
		where id::text like '00000000-0000-0000-0000-00000000a70%')
		= array['00000000-0000-0000-0000-00000000a701', '00000000-0000-0000-0000-00000000a702',
			'00000000-0000-0000-0000-00000000a703']::uuid[],
	'live listings with text and no summary are pending'
);

insert into public.listing_summary (listing_id, text_hash, summary_sv, summary_en, red_flags, model)
values
	('00000000-0000-0000-0000-00000000a701', public.listing_text_hash('Tvåa', 'Ljus'),
		'Ljus tvåa', 'Bright flat', '[]', 'test-model'),
	('00000000-0000-0000-0000-00000000a702', public.listing_text_hash('Etta', 'Ingen text om kontraktet'),
		'Etta', 'Studio',
		'[{"sv": "Kontraktet saknas", "en": "No contract stated", "quote": null}]', 'test-model'),
	('00000000-0000-0000-0000-00000000a703', md5('old text'), 'Hus', 'House', '[]', 'test-model');

-- Checked for signs too (issue #21), so that only the text makes one pending.
update public.listing_summary set warning_signs = '[]'
	where listing_id in ('00000000-0000-0000-0000-00000000a701',
		'00000000-0000-0000-0000-00000000a702', '00000000-0000-0000-0000-00000000a703');

select test.assert(
	(select array_agg(id) from public.pending_listing_summaries(200)
		where id::text like '00000000-0000-0000-0000-00000000a70%')
		= array['00000000-0000-0000-0000-00000000a703']::uuid[],
	'a summary of older text is pending again; current ones are not'
);
select test.assert_raises(
	$$insert into public.listing_summary (listing_id, text_hash, summary_sv, summary_en, red_flags, model)
		values ('00000000-0000-0000-0000-00000000a704', md5('y'), 'x', 'y', '{}', 'm')$$,
	'listing_summary_red_flags_check',
	'red flags must be a list'
);
reset role;

-- Members read their own household's summaries only.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000701"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing_summary) = 2,
	'Dag sees the summaries of Dag''s listings'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000702"}', false);
set role authenticated;
select test.assert(
	(select array_agg(listing_id) from public.listing_summary)
		= array['00000000-0000-0000-0000-00000000a703']::uuid[],
	'Eli sees only Eli''s listing''s summary'
);
reset role;

-- A deleted listing takes its summary with it.
delete from public.listing where id = '00000000-0000-0000-0000-00000000a701';
select test.assert(
	not exists (select 1 from public.listing_summary
		where listing_id = '00000000-0000-0000-0000-00000000a701'),
	'a summary goes with its listing'
);
