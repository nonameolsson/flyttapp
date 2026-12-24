-- Tests for the warning signs' table (issue #298, spec 7.9): a flag by hand and
-- the signs a household has looked into. Ada and Bea share a household, Cleo
-- has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000298a1', 'ada.scam@example.com'),
	('00000000-0000-0000-0000-0000000298a2', 'bea.scam@example.com'),
	('00000000-0000-0000-0000-0000000298a3', 'cleo.scam@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a1"}', false);
select public.create_household('Adas hushåll');
select public.invite_household_member('bea.scam@example.com');
reset role;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000002983a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000298a1'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000002983a3',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000298a3'),
		'Annan gata 3', 'house');

set role anon;
select test.assert_raises(
	'select * from public.scam_flag', 'permission denied', 'anon cannot read scam flags'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a1"}', false);
set role authenticated;
insert into public.scam_flag (listing_id, reason)
values ('00000000-0000-0000-0000-0000002983a1', 'Ville ha pengar utan att visa');
insert into public.scam_flag (listing_id, sign)
values ('00000000-0000-0000-0000-0000002983a1', 'keys_by_post:nycklarna skickas med post');
select test.assert(
	(select count(*) = 2 and bool_and(created_by = auth.uid()
			and household_id = private.current_household_id())
		from public.scam_flag),
	'a row belongs to the household and says who added it'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, reason)
		values ('00000000-0000-0000-0000-0000002983a1', 'En till')$$,
	'scam_flag_flag_idx',
	'a home has one flag'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, sign)
		values ('00000000-0000-0000-0000-0000002983a1', 'keys_by_post:nycklarna skickas med post')$$,
	'scam_flag_sign_idx',
	'a sign is dismissed once'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id) values ('00000000-0000-0000-0000-0000002983a1')$$,
	'scam_flag_check',
	'a row is a flag or a dismissal'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, sign, reason)
		values ('00000000-0000-0000-0000-0000002983a1', 'low_rent:4000', 'Konstigt')$$,
	'scam_flag_check',
	'and not both'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, reason)
		values ('00000000-0000-0000-0000-0000002983a1', 'Uppgav 19900101-1234')$$,
	'scam_flag_reason_check',
	'a personnummer in a reason is refused'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, reason)
		values ('00000000-0000-0000-0000-0000002983a1', '  ')$$,
	'scam_flag_reason_check',
	'an empty reason is refused'
);
select test.assert_raises(
	$$insert into public.scam_flag (listing_id, reason)
		values ('00000000-0000-0000-0000-0000002983a3', 'Fel hushåll')$$,
	'listing_not_in_household',
	'a listing of another household cannot be flagged here'
);
select test.assert_raises(
	$$update public.scam_flag set reason = 'Ändrad'$$,
	'permission denied',
	'a row is never changed'
);

-- Bea sees both, and can dismiss another sign.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a2"}', false);
select test.assert((select count(*) = 2 from public.scam_flag), 'Bea sees what Ada decided');
insert into public.scam_flag (listing_id, sign)
values ('00000000-0000-0000-0000-0000002983a1', 'low_rent:4000');

-- Cleo, in another household, sees and removes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a3"}', false);
select test.assert((select count(*) = 0 from public.scam_flag), 'Cleo sees no flags or dismissals');
delete from public.scam_flag;
select test.assert(
	(select (public.export_my_data()::jsonb -> 'listing' -> 0 -> 'scam_flag') = '[]'::jsonb),
	'Cleo''s export holds none of theirs'
);

-- The export has the rows, the other member as "other member".
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a1"}', false);
select test.assert((select count(*) = 3 from public.scam_flag), 'Cleo could not remove them');
select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select jsonb_array_length(l -> 'scam_flag') = 3
			and l -> 'scam_flag' -> 0 ->> 'reason' = 'Ville ha pengar utan att visa'
			and l -> 'scam_flag' -> 2 ->> 'created_by' = 'other member'
			and not (l -> 'scam_flag' -> 0 ? 'household_id')
		from jsonb_array_elements((:'ada'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-0000002983a1'),
	'the export holds the flag and the dismissals'
);
reset role;

-- The alerts and the digest learn which signs were looked into.
select test.assert(
	pg_get_functiondef('public.pending_alerts()'::regprocedure) like '%scam_flags%'
		and pg_get_functiondef('public.pending_digests()'::regprocedure) like '%scam_flags%',
	'the alerts and the digest get each listing''s rows'
);
set role service_role;
select test.assert((select count(*) >= 3 from public.scam_flag), 'the server can read the rows');
reset role;

-- A deleted account leaves the household's rows behind, without a name.
select set_config('request.jwt.claims', '{}', false);
delete from auth.users where id = '00000000-0000-0000-0000-0000000298a2';
select test.assert(
	(select count(*) = 3 and count(created_by) = 2 from public.scam_flag),
	'the rows stay when the member who added one deletes their account'
);

-- Either member can remove them.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000298a1"}', false);
set role authenticated;
delete from public.scam_flag where sign is null;
delete from public.scam_flag where sign = 'low_rent:4000';
select test.assert((select count(*) = 1 from public.scam_flag), 'a member can remove a row');
reset role;
