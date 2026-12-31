-- Tests for the AI page's queue and latest summaries (admin_ai_queue()).
-- Ivo is an admin, Jon is not. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000b01', 'ivo@example.com'),
	('00000000-0000-0000-0000-000000000b02', 'jon@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b01"}', false);
set role authenticated;
select public.create_household('Ivos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b02"}', false);
select public.create_household('Jons hushåll');
reset role;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000b01');

insert into public.listing (id, household_id, title, description, type, first_seen_at) values
	-- Never summarised.
	('00000000-0000-0000-0000-00000000ab01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000b02'),
		'Kötest ny', 'Ny text', 'apartment', now() - interval '1 hour'),
	-- Summarised from older text.
	('00000000-0000-0000-0000-00000000ab02',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000b02'),
		'Kötest ändrad', 'Ändrad text', 'apartment', now() - interval '2 hours'),
	-- Summarised and up to date.
	('00000000-0000-0000-0000-00000000ab03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000b02'),
		'Kötest klar', 'Klar text', 'apartment', now() - interval '3 hours');

insert into public.listing_summary (listing_id, text_hash, summary_sv, summary_en, model, created_at)
values
	('00000000-0000-0000-0000-00000000ab02', md5('gammal'), 'Förr', 'Before', 'm',
		now() - interval '1 day'),
	('00000000-0000-0000-0000-00000000ab03',
		public.listing_text_hash('Kötest klar', 'Klar text'), 'Klar', 'Done', 'm', now());

-- Members who are not admins cannot read it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b02"}', false);
set role authenticated;
select test.assert_raises(
	'select public.admin_ai_queue()', 'not_admin', 'members cannot read the AI queue'
);
reset role;
set role anon;
select test.assert_raises(
	'select public.admin_ai_queue()', 'permission denied', 'anon cannot read the AI queue'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b01"}', false);
set role authenticated;
create temp table q as select public.admin_ai_queue(200) as v;
reset role;

select test.assert(
	(select jsonb_path_query_array(v -> 'queue', '$[*] ? (@.title starts with "Kötest").title')
		from q) = '["Kötest ny", "Kötest ändrad"]'::jsonb,
	'the queue holds new and changed listings, newest first, not summarised ones'
);
select test.assert(
	(select jsonb_path_query_array(v -> 'queue', '$[*] ? (@.title starts with "Kötest").changed')
		from q) = '[false, true]'::jsonb,
	'the queue says which listings changed since their summary'
);
select test.assert(
	(select jsonb_array_length(v -> 'queue') from q) = (
		-- The queue is of summaries: a home only waiting to be checked for
		-- signs (issue #21) has one.
		select count(*) from public.pending_listing_summaries(200) where not check_only
	),
	'the queue matches the summaries the hourly run takes'
);
select test.assert(
	(select v -> 'recent' -> 0 ->> 'title' from q) = 'Kötest klar'
		and (select (v -> 'recent' -> 0 ->> 'flags')::int from q) = 0,
	'the latest summary comes first'
);
select test.assert(
	not exists (
		select 1 from q, jsonb_array_elements(v -> 'queue') e where e ? 'household_id'
	),
	'the queue never says which household has a listing'
);

drop table q;
