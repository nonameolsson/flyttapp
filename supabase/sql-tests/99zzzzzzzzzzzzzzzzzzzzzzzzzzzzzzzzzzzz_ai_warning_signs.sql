-- Tests for the AI's warning signs beside the listing summary (issue #21).
-- Uses its own made-up people and listings so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000002101', 'siv@example.com'),
	('00000000-0000-0000-0000-000000002102', 'ulf@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002101"}', false);
set role authenticated;
select public.create_household('Sivs hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002102"}', false);
select public.create_household('Ulfs hushåll');
reset role;

insert into public.listing (id, household_id, title, description, type, first_seen_at)
select ('00000000-0000-0000-0000-00000000' || v.id)::uuid,
	(select household_id from public.profile where id = '00000000-0000-0000-0000-000000002101'),
	'Tvåa ' || v.id, 'Ljus tvåa ' || v.id, 'apartment', now() - v.age
from (values
	('c101', interval '1 hour'), ('c102', interval '2 hours'), ('c103', interval '3 hours'),
	('c104', interval '4 hours'), ('c105', interval '3 days')
) as v(id, age);

-- Pasted, from Qasa, from a catalog landlord, from Qasa and Boio merged, and
-- one without a source.
insert into public.listing_source (listing_id, source, external_id) values
	('00000000-0000-0000-0000-00000000c101', 'facebook', 'w-101'),
	('00000000-0000-0000-0000-00000000c102', 'qasa', 'w-102'),
	('00000000-0000-0000-0000-00000000c103', 'simrishamns_bostader', 'w-103'),
	('00000000-0000-0000-0000-00000000c104', 'qasa', 'w-104'),
	('00000000-0000-0000-0000-00000000c104', 'boio', 'w-104b');

set role service_role;
select test.assert(
	(select array_agg(right(id::text, 4) || ':' || check_signs || ':' || check_only || ':' || is_new
		order by id) from public.pending_listing_summaries(200)
		where id::text like '00000000-0000-0000-0000-00000000c1%')
		= array['c101:true:false:true', 'c102:true:false:true', 'c103:false:false:true',
			'c104:false:false:true', 'c105:true:false:false'],
	'only homes entered, pasted or from Qasa alone are checked for signs'
);

-- Summaries made before signs were looked for.
reset role;
insert into public.listing_summary (listing_id, text_hash, summary_sv, summary_en, model)
select id, public.listing_text_hash(title, description), 'Tvåa', 'Flat', 'test-model'
from public.listing
where id in ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c102',
	'00000000-0000-0000-0000-00000000c103', '00000000-0000-0000-0000-00000000c104');
set role service_role;

select test.assert(
	(select array_agg(right(id::text, 4) || ':' || check_only) from public.pending_listing_summaries(200)
		where id::text like '00000000-0000-0000-0000-00000000c1%')
		= array['c105:false', 'c101:true', 'c102:true'],
	'a missing summary comes before a missing check, and unchecked homes are done'
);

update public.listing_summary set warning_signs = '[]'
	where listing_id = '00000000-0000-0000-0000-00000000c101';
update public.listing_summary
	set warning_signs = '[{"kind": "pay_before_viewing", "quote": "Ljus tvåa c102"}]'
	where listing_id = '00000000-0000-0000-0000-00000000c102';
select test.assert(
	(select array_agg(right(id::text, 4)) from public.pending_listing_summaries(200)
		where id::text like '00000000-0000-0000-0000-00000000c1%') = array['c105'],
	'a checked listing is not sent again, with signs or without'
);

-- A changed text is read and checked again.
reset role;
update public.listing set description = 'Ny text' where id = '00000000-0000-0000-0000-00000000c101';
set role service_role;
select test.assert(
	exists (select 1 from public.pending_listing_summaries(200)
		where id = '00000000-0000-0000-0000-00000000c101' and check_signs and not check_only),
	'a changed text is pending again'
);

select test.assert_raises(
	$$update public.listing_summary set warning_signs = '{}'
		where listing_id = '00000000-0000-0000-0000-00000000c102'$$,
	'listing_summary_warning_signs_check',
	'the signs are a list'
);

insert into public.job_run (run_id, stage, started_at, finished_at, counts)
	values ('00000000-0000-0000-0000-00000000c1ff', 'warning_signs', now(), now(), '{}');
reset role;

-- A household reads the signs of its own listings only.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002101"}', false);
set role authenticated;
select test.assert(
	(select warning_signs -> 0 ->> 'kind' from public.listing_summary
		where listing_id = '00000000-0000-0000-0000-00000000c102') = 'pay_before_viewing',
	'a member reads the signs of their own listing'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000002102"}', false);
select test.assert(
	not exists (select 1 from public.listing_summary
		where listing_id = '00000000-0000-0000-0000-00000000c102'),
	'another household does not'
);
reset role;

delete from public.job_run where run_id = '00000000-0000-0000-0000-00000000c1ff';
