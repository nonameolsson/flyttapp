-- Tests for the second-hand wish (issue #267). Ida and Jon share a household.
-- Uses its own made-up people so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000de01', 'ida@example.com'),
	('00000000-0000-0000-0000-00000000de02', 'jon@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000de01"}', false);
set role authenticated;
select public.create_household('Idas hushåll');
reset role;

update public.profile set household_id =
	(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000de01')
	where id = '00000000-0000-0000-0000-00000000de02';

select test.assert(
	(select bool_and(second_hand = 'yes' and second_hand_min_months = 12)
		from public.user_preferences
		where user_id in ('00000000-0000-0000-0000-00000000de01', '00000000-0000-0000-0000-00000000de02')),
	'a member who never answers counts every second-hand home'
);

set role authenticated;
update public.user_preferences set second_hand = 'min_months', second_hand_min_months = 6
	where user_id = '00000000-0000-0000-0000-00000000de01';
select test.assert_raises(
	$$update public.user_preferences set second_hand = 'maybe'$$, 'check constraint',
	'only the three answers are kept'
);
select test.assert_raises(
	$$update public.user_preferences set second_hand_min_months = 25$$, 'check constraint',
	'the months stay within 1 to 24'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000de02"}', false);
select test.assert(
	(select second_hand = 'min_months' and second_hand_min_months = 6
		from public.compare_preferences()),
	'the other member''s answer comes with their scoring preferences'
);
reset role;

-- The listings an alert or a digest is scored from carry the contract and the end.
insert into public.listing (household_id, title, contract_type, available_to)
	select household_id, 'Andrahand på prov', 'second_hand', '2030-06-30'
	from public.profile where id = '00000000-0000-0000-0000-00000000de01';
insert into public.push_subscription (user_id, endpoint, p256dh, auth, created_at)
	values ('00000000-0000-0000-0000-00000000de01', 'https://push.example.com/ida', 'p', 'a',
		now() - interval '1 day');
update public.user_preferences set digest_mode = 'with_alerts', digest_time = '00:00'
	where user_id = '00000000-0000-0000-0000-00000000de01';

select test.assert(
	(select l ->> 'contract_type' = 'second_hand' and l ->> 'available_to' = '2030-06-30'
		from jsonb_array_elements(public.pending_alerts()) r,
			jsonb_array_elements(r -> 'listings') l
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000de01'),
	'pending_alerts() gives the contract and the end of the let'
);
select test.assert(
	(select l ->> 'contract_type' = 'second_hand' and l ->> 'available_to' = '2030-06-30'
		from jsonb_array_elements(public.pending_digests()) r,
			jsonb_array_elements(r -> 'listings') l
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000de01'),
	'pending_digests() gives them too'
);
