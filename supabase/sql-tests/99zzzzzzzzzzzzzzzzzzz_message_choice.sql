-- Tests for the remembered message template and language (spec 7.6). Mira
-- and Nils share a household; all people are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000e71', 'mira.message@example.com'),
	('00000000-0000-0000-0000-000000000e72', 'nils.message@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e71"}', false);
set role authenticated;
select public.create_household('Miras hushåll');

select test.assert(
	(select message_template_id is null and message_language is null from public.user_preferences),
	'nothing is remembered at first'
);

update public.user_preferences
	set message_template_id = '00000000-0000-0000-0000-0000000000f1', message_language = 'en';
select test.assert(
	(select message_template_id = '00000000-0000-0000-0000-0000000000f1' and message_language = 'en'
		from public.user_preferences),
	'a member saves their own last template and language'
);

select test.assert_raises(
	$$update public.user_preferences set message_language = 'de'$$,
	'user_preferences_message_language_check',
	'only Swedish or English'
);
reset role;

-- Nils cannot see or change Mira's choice.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e72"}', false);
set role authenticated;
select public.create_household('Nils hushåll');
update public.user_preferences set message_language = 'sv'
	where user_id = '00000000-0000-0000-0000-000000000e71';
select test.assert(
	(select count(*) from public.user_preferences) = 1,
	'a member reads only their own preferences'
);
reset role;
select test.assert(
	(select message_language from public.user_preferences
		where user_id = '00000000-0000-0000-0000-000000000e71') = 'en',
	'another member cannot change them'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000e71"}', false);
set role authenticated;
select test.assert(
	(select (public.export_my_data() -> 'user_preferences' ->> 'message_language') = 'en'),
	'the data download includes them'
);
reset role;
