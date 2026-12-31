-- Tests for the one housing reference (spec 7.5): the wider limits, and that
-- the database still refuses identity numbers. All people are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000c2a01', 'fia.reference@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c2a01"}', false);
set role authenticated;
select public.create_household('Fias hushåll');

-- What was two fields of 500 and 1000 characters fits in one.
insert into public.finance_profile (user_id, reference_info)
values (auth.uid(), repeat('a', 500) || E'\n' || repeat('b', 1000));
select test.assert(
	(select char_length(reference_info) = 1501 from public.finance_profile where user_id = auth.uid()),
	'the reference has room for both texts'
);
select test.assert_raises(
	$$update public.finance_profile set reference_info = repeat('a', 1601)$$,
	'finance_profile_reference_info_check',
	'the reference still has a limit'
);

insert into public.application_check (user_id, item, ready, note)
values (auth.uid(), 'references', true, repeat('a', 300) || ' · ' || repeat('b', 300));
select test.assert(
	(select char_length(note) = 603 from public.application_check where user_id = auth.uid()),
	'the note has room for both notes'
);
select test.assert_raises(
	$$update public.application_check set note = repeat('a', 701)$$,
	'application_check_note_check',
	'the note still has a limit'
);
select test.assert_raises(
	$$update public.application_check set note = 'Ring 900101-1234'$$,
	'application_check_note_check',
	'the note still refuses identity numbers'
);
