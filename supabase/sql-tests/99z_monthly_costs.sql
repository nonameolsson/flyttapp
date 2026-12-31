-- Tests for the household's cost estimates and income multiple (spec 7.2,
-- 7.5). Alice and Bob share a household; Carol has her own. Amounts are made up.

\set ON_ERROR_STOP on
\set QUIET on

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select cost_electricity_per_m2 = 10 and cost_heating_per_m2 = 10 and cost_water_month = 200
		and cost_internet_month = 350 and cost_other_month = 0 and income_multiple = 3
		from public.household),
	'a household starts with the default estimates and the 3x rule'
);
update public.household set cost_electricity_per_m2 = 8.5, cost_internet_month = 299,
	cost_other_month = 150, income_multiple = 2.5;
select test.assert(
	(select cost_electricity_per_m2 = 8.5 and income_multiple = 2.5 from public.household),
	'members change their household''s estimates'
);
select test.assert_raises(
	'update public.household set income_multiple = 0.5',
	'check constraint',
	'an income multiple below 1 is refused'
);
select test.assert_raises(
	'update public.household set cost_water_month = -1',
	'check constraint',
	'a negative cost is refused'
);
reset role;

-- Carol cannot change Alice's household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
update public.household set income_multiple = 9
	where id = (select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a');
reset role;
select test.assert(
	(select income_multiple = 2.5 from public.household h join public.profile p on p.household_id = h.id
		where p.id = '00000000-0000-0000-0000-00000000000a'),
	'another household''s estimates cannot be changed'
);

-- Move-in estimates (spec 7.5).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select move_in_deposit_months = 0 and move_in_moving_help = 5000 and move_in_other = 0
		from public.household),
	'a household starts with the default move-in estimates'
);
update public.household set move_in_deposit_months = 2, move_in_moving_help = 8000,
	move_in_other = 1500;
select test.assert(
	(select move_in_deposit_months = 2 and move_in_moving_help = 8000 and move_in_other = 1500
		from public.household),
	'members change their household''s move-in estimates'
);
select test.assert_raises(
	'update public.household set move_in_deposit_months = 13',
	'check constraint',
	'a deposit of more than a year''s rent is refused'
);
reset role;
