-- Tests for the check before signing (issue #299, spec 7.3). Ada and Bea share
-- a household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000029a1', 'ada.signing@example.com'),
	('00000000-0000-0000-0000-0000000029a2', 'bea.signing@example.com'),
	('00000000-0000-0000-0000-0000000029a3', 'cleo.signing@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a1"}', false);
select public.create_household('Adas hushåll');
select public.invite_household_member('bea.signing@example.com');
reset role;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000299a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000029a1'),
		'Påhittade gatan 29', 'apartment'),
	('00000000-0000-0000-0000-0000000299a3',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000029a3'),
		'Annan gata 29', 'house');

set role anon;
select test.assert_raises(
	'select * from public.signing_check', 'permission denied', 'anon cannot read the checks'
);
reset role;

-- Ada ticks a step, the way the app saves it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a1"}', false);
set role authenticated;
insert into public.signing_check (listing_id, step, done)
values ('00000000-0000-0000-0000-0000000299a1', 'seen', true)
on conflict (listing_id, step) do update
	set listing_id = excluded.listing_id, step = excluded.step, done = excluded.done;
select test.assert_raises(
	$$insert into public.signing_check (listing_id, step)
		values ('00000000-0000-0000-0000-0000000299a1', 'signs')$$,
	'signing_check_step_check',
	'the warning signs step is not ticked by hand'
);
select test.assert_raises(
	$$insert into public.signing_check (listing_id, step)
		values ('00000000-0000-0000-0000-0000000299a3', 'seen')$$,
	'listing_not_in_household',
	'a listing of another household has no check here'
);
select test.assert_raises(
	$$update public.signing_check set updated_by = '00000000-0000-0000-0000-0000000029a2'$$,
	'permission denied',
	'a member cannot say someone else ticked a step'
);

-- Bea sees Ada's tick, with who and when. Ticking it again keeps Ada's name.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a2"}', false);
select test.assert(
	(select done and updated_by = '00000000-0000-0000-0000-0000000029a1' and updated_at is not null
		from public.signing_check),
	'the other member sees the tick, who set it and when'
);
insert into public.signing_check (listing_id, step, done)
values ('00000000-0000-0000-0000-0000000299a1', 'seen', true)
on conflict (listing_id, step) do update
	set listing_id = excluded.listing_id, step = excluded.step, done = excluded.done;
select test.assert(
	(select updated_by = '00000000-0000-0000-0000-0000000029a1' from public.signing_check),
	'ticking a ticked step keeps who did it'
);
update public.signing_check set done = false;
select test.assert(
	(select not done and updated_by = auth.uid() from public.signing_check),
	'unticking says who did that'
);
update public.signing_check set done = true;

-- Cleo, in another household, sees and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a3"}', false);
select test.assert((select count(*) = 0 from public.signing_check), 'Cleo sees no ticks');
update public.signing_check set done = false;
delete from public.signing_check;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a1"}', false);
select test.assert(
	(select done from public.signing_check), 'Cleo could not change or remove it'
);

-- The export has the tick, the other member as "other member".
select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select jsonb_array_length(l -> 'signing_check') = 1
			and l -> 'signing_check' -> 0 ->> 'step' = 'seen'
			and (l -> 'signing_check' -> 0 ->> 'done')::boolean
			and l -> 'signing_check' -> 0 ->> 'updated_by' = 'other member'
			and not (l -> 'signing_check' -> 0 ? 'household_id')
		from jsonb_array_elements((:'ada'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-0000000299a1'),
	'the export holds the check'
);

-- A deleted account leaves the tick behind, without a name.
reset role;
select set_config('request.jwt.claims', '{}', false);
delete from auth.users where id = '00000000-0000-0000-0000-0000000029a2';
select test.assert(
	(select done and updated_by is null from public.signing_check
		where listing_id = '00000000-0000-0000-0000-0000000299a1'),
	'the tick stays when the member who set it deletes their account'
);
