-- Tests for the "ready to apply" checklist and the summary's documents
-- section (spec 7.5). Ada and Ben share a household, Cy has another. All
-- people and dates are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000a9f01', 'ada@example.com'),
	('00000000-0000-0000-0000-0000000a9f02', 'ben@example.com'),
	('00000000-0000-0000-0000-0000000a9f03', 'cy@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a9f03"}', false);
set role authenticated;
select public.create_household('Cys hushåll');
insert into public.application_check (user_id, item, ready)
values (auth.uid(), 'id', true);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a9f01"}', false);
select public.create_household('Adas hushåll');
select public.invite_household_member('ben@example.com');
update public.profile set display_name = 'Ada' where id = auth.uid();
reset role;

set role anon;
select test.assert_raises(
	'select * from public.application_check', 'permission denied', 'anon cannot read the checklist'
);
reset role;

-- Ada ticks her own documents and one of Ben's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a9f01"}', false);
set role authenticated;
insert into public.application_check (user_id, item, ready, ready_on, note) values
	(auth.uid(), 'employment_certificate', true, '2026-11-02', 'Från HR'),
	(auth.uid(), 'id', true, null, null),
	(auth.uid(), 'credit_check', false, null, 'Beställd');
insert into public.application_check (user_id, item, ready)
values ('00000000-0000-0000-0000-0000000a9f02', 'income_proof', true);

select test.assert(
	(select count(*) = 4
		and bool_and(household_id = private.current_household_id())
		and bool_and(updated_by = auth.uid())
		from public.application_check),
	'Ada sees her household''s checklist only, with who changed it'
);
select test.assert_raises(
	$$insert into public.application_check (user_id, item) values ('00000000-0000-0000-0000-0000000a9f03', 'id')$$,
	'check_member_not_in_household',
	'a check for a member of another household is refused'
);
select test.assert_raises(
	$$insert into public.application_check (user_id, item) values (auth.uid(), 'payslip')$$,
	'application_check_item_check',
	'an unknown item is refused'
);
select test.assert_raises(
	$$insert into public.application_check (user_id, item) values (auth.uid(), 'id')$$,
	'duplicate key',
	'each member has one row per item'
);
select test.assert_raises(
	$$update public.application_check set note = 'Mitt personnummer 900101-1234' where item = 'id'$$,
	'check constraint',
	'personal identity numbers are refused in a note'
);
select test.assert_raises(
	$$update public.application_check set user_id = '00000000-0000-0000-0000-0000000a9f02'
		where item = 'id' and user_id = auth.uid()$$,
	'permission denied',
	'a check cannot be moved to another member'
);
update public.application_check set ready = true, ready_on = '2026-12-01'
	where user_id = auth.uid() and item = 'credit_check';

-- The household's default summary options.
update public.household set summary_fields = array['names', 'documents', 'savings_range'],
	summary_language = 'en';
select test.assert(
	(select summary_fields = array['names', 'documents', 'savings_range'] and summary_language = 'en'
		from public.household),
	'the household saves its default summary options'
);
select test.assert_raises(
	$$update public.household set summary_fields = array['names', 'savings', 'savings_range']$$,
	'check constraint',
	'the default options cannot hold exact savings and a range'
);
select test.assert_raises(
	$$update public.household set summary_fields = array['passport']$$,
	'check constraint',
	'the default options hold only known field groups'
);
select test.assert_raises(
	$$update public.household set summary_language = 'de'$$,
	'check constraint',
	'the default language is Swedish or English'
);

-- The summary lists the documents marked ready, in checklist order, only
-- when the group is chosen.
select test.assert(
	not (public.preview_summary(array['names']) -> 'members' -> 0 ? 'documents'),
	'documents are left out unless chosen'
);
select public.preview_summary(array['names', 'documents'])::jsonb as summary \gset
select test.assert(
	(:'summary'::jsonb) -> 'members' -> 0 -> 'documents' = '[
		{"item": "id"},
		{"item": "employment_certificate", "ready_on": "2026-11-02"},
		{"item": "credit_check", "ready_on": "2026-12-01"}
	]'::jsonb,
	'Ada''s ready documents come in checklist order with their dates'
);
select test.assert(
	(:'summary'::jsonb) -> 'members' -> 1 -> 'documents' = '[{"item": "income_proof"}]'::jsonb,
	'Ben''s ready document is listed too'
);
select test.assert(
	(:'summary'::jsonb)::text not like '%HR%',
	'notes never reach the summary'
);

-- A share link can show the documents.
insert into public.share_link (fields, expires_at)
values (array['documents'], now() + interval '1 day');
select token as token from public.share_link limit 1 \gset
reset role;
set role anon;
select test.assert(
	jsonb_array_length(public.shared_summary(:'token') -> 'members' -> 0 -> 'documents') = 3,
	'a share link shows the documents section'
);
reset role;

-- Ben unticks his document: it leaves the summary.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a9f02"}', false);
set role authenticated;
update public.application_check set ready = false where user_id = auth.uid();
select test.assert(
	not (public.preview_summary(array['documents']) -> 'members' -> 1 ? 'documents'),
	'a document no longer ready leaves the summary'
);

-- The export holds the household's checklist, Ada's rows as "other member".
select public.export_my_data()::jsonb as ben \gset
select test.assert(
	jsonb_array_length((:'ben'::jsonb) -> 'application_check') = 4
		and (select count(*) from jsonb_array_elements((:'ben'::jsonb) -> 'application_check') c
			where c ->> 'user_id' = 'other member') = 3
		and (select count(*) from jsonb_array_elements((:'ben'::jsonb) -> 'application_check') c
			where c ->> 'user_id' = 'you') = 1
		and not ((:'ben'::jsonb) -> 'application_check' -> 0 ? 'household_id'),
	'the export holds the household''s checklist, the other member''s as "other member"'
);
select test.assert(
	(:'ben'::jsonb) -> 'household' -> 'summary_language' = '"en"',
	'the export holds the household''s default summary options'
);

-- Ben leaves and takes his checklist along.
select test.assert(public.leave_household() = 'left', 'Ben leaves the household');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a9f01"}', false);
select test.assert(
	(select count(*) from public.application_check) = 3
		and not exists (
			select 1 from public.application_check where user_id = '00000000-0000-0000-0000-0000000a9f02'
		),
	'a member who leaves takes their checklist along'
);
reset role;
