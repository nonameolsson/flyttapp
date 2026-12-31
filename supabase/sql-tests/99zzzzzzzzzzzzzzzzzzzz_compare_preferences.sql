-- Tests for compare_preferences() (spec 7.3). Eli and Flo share a household,
-- Gus has another. Uses its own made-up people so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000ce01', 'eli@example.com'),
	('00000000-0000-0000-0000-00000000ce02', 'flo@example.com'),
	('00000000-0000-0000-0000-00000000ce03', 'gus@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000ce03"}', false);
set role authenticated;
select public.create_household('Gus hushåll');
select test.assert(
	(select count(*) = 0 from public.compare_preferences()),
	'a member alone in the household gets nobody else''s preferences'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000ce01"}', false);
select public.create_household('Elis hushåll');
reset role;

update public.profile set household_id =
	(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000ce01')
	where id = '00000000-0000-0000-0000-00000000ce02';
update public.user_preferences set weight_price = 9, rent_max = 12500
	where user_id = '00000000-0000-0000-0000-00000000ce02';

set role authenticated;
select test.assert(
	(select count(*) = 1 and bool_and(user_id = '00000000-0000-0000-0000-00000000ce02')
			and bool_and(weight_price = 9) and bool_and(rent_max = 12500)
		from public.compare_preferences()),
	'a member gets the other member''s scoring preferences, and only theirs'
);
select test.assert(
	(select count(*) = 1 from public.user_preferences),
	'the other member''s preferences row itself stays unreadable'
);
reset role;

set role anon;
select test.assert_raises(
	'select * from public.compare_preferences()', 'permission denied',
	'anon cannot call compare_preferences()'
);
reset role;
