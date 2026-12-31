-- Tests for changes on landlords' vacancy pages (issue #51, spec 7.4, 7.10).
-- Ada and Bo share a household that follows the made-up landlord; Cy has a
-- household that does not. User a (00..0a) is an admin from 95_landlords.sql.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000a51', 'ada.vakans@example.com'),
	('00000000-0000-0000-0000-000000000a52', 'bo.vakans@example.com'),
	('00000000-0000-0000-0000-000000000a53', 'cy.vakans@example.com');

insert into public.landlord (id, name, municipality, website, vacancy_url)
values ('exempel_hyr', 'Exempel Hyr', 'Påhittby', 'https://exempel.example',
	'https://exempel.example/lediga');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a53"}', false);
set role authenticated;
select public.create_household('Cys hushåll');
insert into public.search_area (name, center_lat, center_lng) values ('Annanstad', 57.0, 12.0);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a51"}', false);
select public.create_household('Adas hushåll');
select public.invite_household_member('bo.vakans@example.com');
insert into public.search_area (name, center_lat, center_lng, landlords)
values ('Påhittby', 55.5, 14.0, array['exempel_hyr']);

-- Members can neither record pages nor read what is pending.
select test.assert_raises(
	$$select public.record_vacancy_page('exempel_hyr', 'h1', 0, null)$$,
	'permission denied',
	'members cannot record vacancy pages'
);
select test.assert_raises(
	'select public.pending_vacancy_page_notices()',
	'permission denied',
	'members cannot read pending vacancy page notices'
);
select test.assert_raises(
	'select * from public.vacancy_page',
	'permission denied',
	'members cannot read vacancy page hashes'
);
select test.assert_raises(
	'select public.admin_vacancy_pages()',
	'not_admin',
	'only admins see vacancy page changes'
);
reset role;

set role service_role;
select test.assert(
	not public.record_vacancy_page('exempel_hyr', 'h1', 0, null),
	'the first read only stores the hash'
);
select test.assert(
	not public.record_vacancy_page('exempel_hyr', 'h1', 0, null),
	'the same text is no change'
);
select test.assert(
	not public.record_vacancy_page('exempel_hyr', 'h2', 1, null),
	'changed text that brought a new listing is no change to tell'
);
select test.assert(
	(select text_hash = 'h2' from public.vacancy_page where landlord_id = 'exempel_hyr'),
	'the newest hash is kept'
);
select test.assert(
	public.record_vacancy_page('exempel_hyr', 'h3', 0, null),
	'changed text without a new listing is recorded'
);
select test.assert(
	not public.record_vacancy_page('exempel_hyr', 'h4', 0, null),
	'a second change within the day is not told again'
);
select test.assert(
	(select count(*) = 1 from public.vacancy_page_change where landlord_id = 'exempel_hyr')
		and (select text_hash = 'h4' from public.vacancy_page where landlord_id = 'exempel_hyr'),
	'one change is recorded and the hash still follows the page'
);

create temporary table pending as
	select (r ->> 'user_id')::uuid as user_id, c ->> 'id' as change_id,
		c ->> 'landlord_id' as landlord_id, c ->> 'landlord' as landlord
	from jsonb_array_elements(public.pending_vacancy_page_notices()) r,
		jsonb_array_elements(r -> 'changes') c
	where r ->> 'user_id' like '00000000-0000-0000-0000-000000000a5%';
reset role;

select test.assert(
	(select count(*) = 2
		and bool_and(landlord = 'Exempel Hyr' and landlord_id = 'exempel_hyr')
		and bool_and(user_id in (
			'00000000-0000-0000-0000-000000000a51', '00000000-0000-0000-0000-000000000a52'))
		from pending),
	'both members of the following household hear of the change, the other household does not'
);

-- Once Ada is told, only Bo is pending.
insert into public.vacancy_page_notice (change_id, user_id, sent_at)
select change_id::uuid, user_id, now() from pending
where user_id = '00000000-0000-0000-0000-000000000a51';

set role service_role;
select test.assert(
	(select array_agg(r ->> 'user_id') = array['00000000-0000-0000-0000-000000000a52']
		from jsonb_array_elements(public.pending_vacancy_page_notices()) r
		where r ->> 'user_id' like '00000000-0000-0000-0000-000000000a5%'),
	'a member is told about a change once'
);
reset role;

-- A landlord whose vacancy page was removed tells no one.
update public.landlord set vacancy_url = null where id = 'exempel_hyr';
set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_vacancy_page_notices()) r
		where r ->> 'user_id' like '00000000-0000-0000-0000-000000000a5%'
	),
	'no notices for a landlord without a vacancy page'
);
reset role;
update public.landlord set vacancy_url = 'https://exempel.example/lediga' where id = 'exempel_hyr';

-- Ada reads her own notices only; the in-app list takes the new kind.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a51"}', false);
set role authenticated;
select test.assert(
	(select count(*) = 1 from public.vacancy_page_notice),
	'a member reads their own vacancy page notices'
);
select test.assert(
	(public.export_my_data() -> 'vacancy_page_notice' -> 0 ->> 'sent_at') is not null,
	'the data download holds the member''s vacancy page notices'
);
reset role;
insert into public.notification (user_id, kind, title, body, url)
values ('00000000-0000-0000-0000-000000000a51', 'vacancy_page', 'Exempel Hyr har uppdaterat sin vakanssida',
	'Titta själv.', '/landlords/exempel_hyr/vacancies');

-- Admins see each page's changes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select (v -> 'changes')::int = 1 and v ->> 'last_change_at' is not null
		from (select public.admin_vacancy_pages() -> 'exempel_hyr' as v) s),
	'admins see the changes without a new listing'
);
reset role;

-- ---------------------------------------------------------------------------
-- What changed (issue #160): the page's text is kept, a change holds the
-- text before and after, and its AI sentence reaches the notice and the
-- member's own page.
-- ---------------------------------------------------------------------------

insert into public.landlord (id, name, municipality, website, vacancy_url)
values ('exempel_bo', 'Exempel Bo', 'Påhittby', 'https://exempel-bo.example',
	'https://exempel-bo.example/lediga');
update public.search_area set landlords = array['exempel_hyr', 'exempel_bo']
where name = 'Påhittby';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a51"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.record_vacancy_page('exempel_bo', 'b1', 0, 'Lediga')$$,
	'permission denied',
	'members cannot record vacancy pages with their text'
);
reset role;

set role service_role;
select test.assert(
	not public.record_vacancy_page('exempel_bo', 'b1', 0, 'Lediga lägenheter'),
	'the first read with text only stores it'
);
select test.assert(
	public.record_vacancy_page('exempel_bo', 'b2', 0, E'Lediga lägenheter\nTvå rum på Påhittegatan 3'),
	'a changed text is recorded'
);
reset role;

select test.assert(
	(select page_text = E'Lediga lägenheter\nTvå rum på Påhittegatan 3'
		from public.vacancy_page where landlord_id = 'exempel_bo'),
	'the newest text is kept with its hash'
);
select test.assert(
	(select before_text = 'Lediga lägenheter'
			and after_text = E'Lediga lägenheter\nTvå rum på Påhittegatan 3'
			and described_at is null
		from public.vacancy_page_change where landlord_id = 'exempel_bo'),
	'the change holds the text before and after'
);

-- The fetch endpoint saves the sentence.
set role service_role;
update public.vacancy_page_change
set summary_sv = 'En tvåa på Påhittegatan har lagts till.',
	summary_en = 'A two-room flat on Påhittegatan was added.',
	summary_model = 'test-model',
	described_at = now()
where landlord_id = 'exempel_bo';
select test.assert(
	(select bool_and(c ->> 'summary_sv' = 'En tvåa på Påhittegatan har lagts till.'
			and c ->> 'summary_en' = 'A two-room flat on Påhittegatan was added.')
		from jsonb_array_elements(public.pending_vacancy_page_notices()) r,
			jsonb_array_elements(r -> 'changes') c
		where c ->> 'landlord_id' = 'exempel_bo'),
	'pending notices carry the sentence'
);
reset role;

-- Before she is told, Ada sees no change on the page; after, she does.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a51"}', false);
set role authenticated;
select test.assert(
	public.vacancy_page_changes('exempel_bo') = '[]'::jsonb,
	'a member sees no change they were not told about'
);
reset role;

insert into public.vacancy_page_notice (change_id, user_id, sent_at)
select id, '00000000-0000-0000-0000-000000000a51', now()
from public.vacancy_page_change where landlord_id = 'exempel_bo';

set role authenticated;
select test.assert(
	(select jsonb_array_length(v) = 1
			and v -> 0 ->> 'summary_sv' = 'En tvåa på Påhittegatan har lagts till.'
			and v -> 0 ? 'detected_at'
			and not v -> 0 ? 'before_text'
		from (select public.vacancy_page_changes('exempel_bo') as v) s),
	'a member sees the sentence of a change they were told about, not the page text'
);
select test.assert_raises(
	'select * from public.vacancy_page_change',
	'permission denied',
	'members cannot read vacancy page changes directly'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a52"}', false);
select test.assert(
	public.vacancy_page_changes('exempel_bo') = '[]'::jsonb,
	'another member''s notice shows nothing to Bo'
);
reset role;

set role anon;
select test.assert_raises(
	$$select public.vacancy_page_changes('exempel_bo')$$,
	'permission denied',
	'anonymous visitors cannot read vacancy page changes'
);
reset role;

-- Only the four-argument version is left (issue #173).
select test.assert(
	(select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
		where n.nspname = 'public' and p.proname = 'record_vacancy_page'
			and pg_get_function_identity_arguments(p.oid)
				= 'p_landlord text, p_hash text, p_new integer, p_text text'),
	'only the four-argument record_vacancy_page() exists'
);
