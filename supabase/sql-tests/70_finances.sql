-- Tests for finance profiles, the landlord summary and share links (spec 7.5,
-- 10). Alice and Bob share "Testhushållet"; Carol has her own household. All
-- names, employers and amounts here are made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Anonymous visitors see nothing directly.
set role anon;
select test.assert_raises('select * from public.finance_profile', 'permission denied', 'anon cannot read finances');
select test.assert_raises('select * from public.share_link', 'permission denied', 'anon cannot read share links');
select test.assert_raises('select * from public.share_link_view', 'permission denied', 'anon cannot read link views');
select test.assert_raises(
	'select public.preview_summary(array[''income''])', 'permission denied', 'anon cannot preview a summary'
);
reset role;

-- Alice fills in her own profile and Bob's, and the household introduction.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.finance_profile (
	user_id, employer, position, employment_type, employment_start, monthly_income, savings,
	current_housing, reference_info, pets, smoking
) values (
	'00000000-0000-0000-0000-00000000000a', 'Exempelbolaget AB', 'Utvecklare', 'permanent',
	'2020-03-01', 42000, 180000, 'Hyresrätt i Exempelstad', 'Tidigare hyresvärd: Exempel Fastigheter',
	'En katt', false
);
insert into public.finance_profile (user_id, employment_type, monthly_income, savings)
values ('00000000-0000-0000-0000-00000000000b', 'probationary', 30000, 20000);
update public.household set summary_intro = 'Vi är två lugna vuxna som söker ett hem.';

select test.assert(
	(select count(*) from public.finance_profile) = 2,
	'Alice sees both members'' finances'
);
select test.assert(
	(select updated_by = auth.uid() and household_id = private.current_household_id()
		from public.finance_profile where user_id = '00000000-0000-0000-0000-00000000000b'),
	'a profile records the household and who changed it'
);
select test.assert_raises(
	$$insert into public.finance_profile (user_id, monthly_income)
		values ('00000000-0000-0000-0000-00000000000c', 1)$$,
	'row-level security',
	'finances cannot be added for someone outside the household'
);
select test.assert_raises(
	$$update public.finance_profile set reference_info = 'Ring 19900101-1234'
		where user_id = auth.uid()$$,
	'check constraint',
	'personal identity numbers are refused'
);
select test.assert_raises(
	$$update public.household set summary_intro = 'Mitt personnummer är 900101-1234.'$$,
	'check constraint',
	'personal identity numbers are refused in the introduction'
);
update public.finance_profile set reference_info = 'Ring 070-123 45 67 eller 0701234567'
	where user_id = auth.uid();
select test.assert(
	(select reference_info like 'Ring 070%' from public.finance_profile where user_id = auth.uid()),
	'phone numbers are not mistaken for identity numbers'
);
select test.assert_raises(
	$$update public.finance_profile set monthly_income = -1 where user_id = auth.uid()$$,
	'check constraint',
	'a negative income is refused'
);
select test.assert_raises(
	$$update public.finance_profile set employment_type = 'astronaut' where user_id = auth.uid()$$,
	'check constraint',
	'unknown employment types are refused'
);

-- The preview contains only the chosen fields.
select test.assert(
	public.preview_summary(array['income', 'ratio'], 9000)
		= '{"fields": ["income", "ratio"], "rent_sek": 9000, "rent_to_income": 0.1250,
			"combined_income": 72000,
			"members": [{"monthly_income": 42000}, {"monthly_income": 30000}]}'::jsonb,
	'the preview has income and the ratio and nothing else'
);
select test.assert(
	(select (s -> 'members' -> 0) = '{}'::jsonb and s ? 'rent_to_income' and not s ? 'combined_income'
		from public.preview_summary(array['ratio'], 9000) s),
	'the ratio can be shown without the incomes'
);
select test.assert(
	(select s -> 'combined_savings_band' = '[100000, 250000]'::jsonb
		and s -> 'members' -> 1 -> 'savings_band' = '[0, 25000]'::jsonb
		and not s ? 'combined_savings'
		and s::text not like '%180000%'
		from public.preview_summary(array['savings_range']) s),
	'savings as a range never reveal the amount'
);
select test.assert(
	(select s ->> 'household' = 'Testhushållet'
		and s -> 'members' -> 0 ->> 'name' = 'Alice'
		and s ->> 'introduction' like 'Vi är två%'
		and s -> 'members' -> 0 ->> 'employer' = 'Exempelbolaget AB'
		and s -> 'members' -> 0 ->> 'pets' = 'En katt'
		and s -> 'members' -> 0 -> 'smoking' = 'false'::jsonb
		and s::text not like '%@example.com%'
		from public.preview_summary(array['names', 'intro', 'employment', 'pets_smoking']) s),
	'names, introduction, employment and pets are shown when chosen, never an email address'
);

-- Share links.
select test.assert_raises(
	$$insert into public.share_link (fields, expires_at) values ('{income}', now() + interval '91 days')$$,
	'row-level security',
	'a link lasts at most 90 days'
);
select test.assert_raises(
	$$insert into public.share_link (fields, expires_at) values ('{income}', now() - interval '1 day')$$,
	'row-level security',
	'a link cannot start out expired'
);
select test.assert_raises(
	$$insert into public.share_link (fields, expires_at) values ('{income,bank}', now() + interval '7 days')$$,
	'check constraint',
	'unknown fields are refused'
);
select test.assert_raises(
	$$insert into public.share_link (fields, expires_at)
		values ('{savings,savings_range}', now() + interval '7 days')$$,
	'check constraint',
	'savings are shown either exactly or as a range'
);
select test.assert_raises(
	$$insert into public.share_link (fields, expires_at, token)
		values ('{income}', now() + interval '7 days', repeat('0', 64))$$,
	'permission denied',
	'members cannot choose the token'
);
insert into public.share_link (label, fields, rent_sek, language, expires_at)
values ('Exempel Fastigheter', '{names,income,ratio}', 9000, 'en', now() + interval '7 days');
insert into public.share_link (fields, expires_at) values ('{intro}', now() + interval '7 days');
select test.assert(
	(select bool_and(token ~ '^[0-9a-f]{64}$' and created_by = auth.uid()) and count(distinct token) = 2
		from public.share_link),
	'links get distinct 64-character random tokens'
);
select token as alice_token from public.share_link where label = 'Exempel Fastigheter' \gset
select token as revoked_token from public.share_link where label is null \gset
-- Alice opening her own link does not count as a view.
select test.assert(
	public.shared_summary(:'alice_token') ->> 'household' = 'Testhushållet',
	'a member can open their own link'
);
update public.share_link set revoked_at = now() where label is null;
-- Restoring a revoked link changes nothing (checked below).
update public.share_link set revoked_at = null where label is null;
reset role;
select test.assert(
	(select count(*) from public.share_link_view) = 0,
	'a member''s own visit is not logged'
);
select test.assert(
	(select revoked_at is not null from public.share_link where token = :'revoked_token'),
	'the revoked link stays revoked'
);

-- A landlord with the link sees only the chosen fields.
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select test.assert(
	(select s ->> 'language' = 'en'
		and s ? 'expires_at'
		and s -> 'fields' = '["names", "income", "ratio"]'::jsonb
		and s ->> 'combined_income' = '72000'
		and s -> 'members' -> 1 = '{"monthly_income": 30000}'::jsonb
		and s::text not like '%Exempelbolaget%'
		and s::text not like '%180000%'
		and not s ? 'introduction'
		from public.shared_summary(:'alice_token') s),
	'a share link shows only its fields, in its language'
);
select test.assert(public.shared_summary(:'revoked_token') is null, 'a revoked link shows nothing');
select test.assert(public.shared_summary(repeat('a', 64)) is null, 'an unknown token shows nothing');
select test.assert(public.shared_summary('x'' or 1=1 --') is null, 'a malformed token shows nothing');
select test.assert(public.shared_summary(:'alice_token', 'pdf') is not null, 'the PDF can be fetched');
select test.assert_raises(
	'select public.preview_summary(array[''income''])',
	'permission denied',
	'a landlord cannot preview the household''s own summary'
);
reset role;
select test.assert(
	(select count(*) = 2 and count(*) filter (where kind = 'pdf') = 1 from public.share_link_view),
	'each visit by someone else is logged with its kind'
);

-- An expired link shows nothing.
update public.share_link set expires_at = now() - interval '1 minute' where token = :'alice_token';
set role anon;
select test.assert(public.shared_summary(:'alice_token') is null, 'an expired link shows nothing');
reset role;

-- Carol sees none of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.finance_profile) = 0
		and (select count(*) from public.share_link) = 0
		and (select count(*) from public.share_link_view) = 0,
	'another household sees no finances, links or views'
);
select test.assert(
	(select (s -> 'members') = '[{}]'::jsonb from public.preview_summary(array['income']) s),
	'another household''s preview has only its own (empty) member'
);
update public.finance_profile set monthly_income = 1;
delete from public.share_link;
reset role;
select test.assert(
	(select sum(monthly_income) from public.finance_profile) = 72000
		and (select count(*) from public.share_link) = 2,
	'another household cannot change finances or delete links'
);

-- Bob can update Alice's entry too; deleting a member removes their finances.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
update public.finance_profile set monthly_income = 43000
	where user_id = '00000000-0000-0000-0000-00000000000a';
select test.assert(
	(select monthly_income = 43000 and updated_by = auth.uid() from public.finance_profile
		where user_id = '00000000-0000-0000-0000-00000000000a'),
	'either member can correct the household''s finances'
);
reset role;
