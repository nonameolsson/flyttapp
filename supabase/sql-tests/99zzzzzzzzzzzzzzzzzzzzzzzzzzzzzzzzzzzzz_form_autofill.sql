-- Tests for filling in application forms (spec 7.20). Disa and Eli share a
-- household, Fia has another. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000030a1', 'disa.form@example.com'),
	('00000000-0000-0000-0000-0000000030a2', 'eli.form@example.com'),
	('00000000-0000-0000-0000-0000000030a3', 'fia.form@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000030a3"}', false);
set role authenticated;
select public.create_household('Fias hushåll');
insert into public.finance_profile (user_id, employer)
values ('00000000-0000-0000-0000-0000000030a3', 'Hemliga bolaget');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000030a1"}', false);
select public.create_household('Disas hushåll');
select public.invite_household_member('eli.form@example.com');
reset role;

set role anon;
select test.assert_raises(
	'select * from public.autofill_key', 'permission denied', 'anon cannot read keys'
);
select test.assert_raises(
	'select public.create_autofill_key()', 'permission denied', 'anon cannot make a key'
);
select test.assert_raises(
	'select public.autofill_data(''x'')', 'permission denied', 'anon cannot use a key directly'
);
reset role;

set role authenticated;
insert into public.finance_profile (user_id, first_name, last_name, home_address, monthly_income, savings)
values ('00000000-0000-0000-0000-0000000030a1', 'Disa', 'Påhittad', 'Testgatan 1', 30000, 99999);
select test.assert_raises(
	$$update public.finance_profile set landlord_contact = 'Ring 19900101-1234'
		where user_id = auth.uid()$$,
	'check constraint', 'a personal identity number is refused'
);
select test.assert_raises(
	'select key_hash from public.autofill_key', 'permission denied', 'members cannot read the hash'
);
select test.assert_raises(
	'select public.autofill_data(''x'')', 'permission denied', 'members cannot use a key directly'
);
select set_config('test.key1', public.create_autofill_key(), false);
select set_config('test.key2', public.create_autofill_key(), false);
select test.assert(
	(select count(user_id) from public.autofill_key) = 1, 'a member has one key'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000030a2"}', false);
select test.assert(
	(select count(user_id) from public.autofill_key) = 0, 'the other member does not see it'
);
delete from public.autofill_key;
reset role;

set role service_role;
select test.assert(
	public.autofill_data(current_setting('test.key1')) is null, 'a replaced key stops working'
);
select test.assert(public.autofill_data('') is null, 'an empty key gives nothing');
select test.assert(
	public.autofill_data(current_setting('test.key2')) #>> '{members,0,first_name}' = 'Disa',
	'the key gives its owner first, and another member cannot remove it'
);
select test.assert(
	jsonb_array_length(public.autofill_data(current_setting('test.key2')) -> 'members') = 2
		and (public.autofill_data(current_setting('test.key2')) #>> '{household,adults}') = '2',
	'the household comes with it'
);
select test.assert(
	public.autofill_data(current_setting('test.key2'))::text not like '%Hemliga%'
		and public.autofill_data(current_setting('test.key2'))::text not like '%99999%',
	'other households and savings are not in it'
);
reset role;

select test.assert(
	(select last_used_at is not null from public.autofill_key
		where user_id = '00000000-0000-0000-0000-0000000030a1'),
	'using a key is noted'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000030a1"}', false);
set role authenticated;
select test.assert(
	public.export_my_data() #>> '{finance_profile,home_address}' = 'Testgatan 1',
	'the download has the new details'
);
delete from public.autofill_key where user_id = auth.uid();
reset role;
set role service_role;
select test.assert(
	public.autofill_data(current_setting('test.key2')) is null, 'a removed key stops working'
);
reset role;
