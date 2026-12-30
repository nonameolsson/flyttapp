-- Tests for an admin's correction of a fetched home (spec 5). Pia and Rut are
-- in different households. The streets are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000fc01', 'pia.fix@example.com'),
	('00000000-0000-0000-0000-00000000fc02', 'rut.fix@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000fca1', 'Piahemmet'),
	('00000000-0000-0000-0000-00000000fca2', 'Ruthemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000fca1'
	where id = '00000000-0000-0000-0000-00000000fc01';
update public.profile set household_id = '00000000-0000-0000-0000-00000000fca2'
	where id = '00000000-0000-0000-0000-00000000fc02';
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-00000000fc01');

create function test.fix_fetch(p_household text, p_items jsonb)
returns void
language sql
as $$
	select public.ingest_listings('boio', p_items, ('00000000-0000-0000-0000-00000000' || p_household)::uuid);
$$;
create function test.fix_item(p_id text, p_address text, p_more jsonb default '{}')
returns jsonb
language sql
as $$
	select jsonb_build_object(
		'external_id', p_id, 'address', p_address, 'area', 'Simrishamn',
		'rooms', 2, 'size_m2', 50, 'rent_sek', 7000
	) || p_more;
$$;
-- Both households' copies of a home: "address@lat,lng", with "~" when looked up.
create function test.fix_at(p_id text)
returns text
language sql
as $$
	select string_agg(l.address || '@' || coalesce(l.lat || ',' || l.lng, 'none')
		|| case when l.position_looked_up then '~' else '' end, ' ' order by l.household_id)
	from public.listing l join public.listing_source s on s.listing_id = l.id
	where s.source = 'boio' and s.external_id = p_id;
$$;
create function test.fix_id(p_id text)
returns uuid
language sql
security definer
as $$
	select l.id from public.listing l join public.listing_source s on s.listing_id = l.id
	where s.external_id = p_id and l.household_id = '00000000-0000-0000-0000-00000000fca1';
$$;

select test.fix_fetch('fca1', jsonb_build_array(
	test.fix_item('f1', 'Lagagatan 4A'),
	test.fix_item('f2', 'Felstavadgatan 2', '{"lat": 55.1, "lng": 14.1, "rent_sek": 9000}')
));
select test.fix_fetch('fca2', jsonb_build_array(test.fix_item('f1', 'Lagagatan 4A')));
select test.assert(test.fix_at('f1') = 'Lagagatan 4A@none Lagagatan 4A@none', 'no position to begin with');

-- Only an admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000fc02"}', false);
set role authenticated;
select test.assert_raises(
	format('select public.admin_correct_listing(%L, null, 55.5, 14.3)', test.fix_id('f1')), 'not_admin',
	'members cannot correct a fetched home'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000fc01"}', false);
select test.assert_raises(
	format('select public.admin_correct_listing(%L, null, 55.5, null)', test.fix_id('f1')),
	'invalid_correction', 'half a position is refused'
);

-- A position reaches every household and stays through the fetch.
select public.admin_correct_listing(test.fix_id('f1'), 'Lagagatan 4A', 55.5, 14.3);
reset role;
select test.assert(test.fix_at('f1') = 'Lagagatan 4A@55.5,14.3 Lagagatan 4A@55.5,14.3',
	'every household gets the position');
select test.fix_fetch('fca1', jsonb_build_array(
	test.fix_item('f1', 'Lagagatan 4A', '{"lat": 58, "lng": 15}'),
	test.fix_item('f2', 'Felstavadgatan 2', '{"lat": 55.1, "lng": 14.1, "rent_sek": 9000}'),
	test.fix_item('f3', 'Lagagatan 4 A', '{"rent_sek": 12000}')
));
select test.fix_fetch('fca2', jsonb_build_array(test.fix_item('f1', 'Lagagatan 4A')));
select test.assert(test.fix_at('f1') = 'Lagagatan 4A@55.5,14.3 Lagagatan 4A@55.5,14.3',
	'the fetch keeps it, also when the source gives another');
select test.assert(test.fix_at('f3') = 'Lagagatan 4 A@55.5,14.3~', 'the next home at the address gets it');

-- An address: the source's position stays, and the fetch keeps the address.
set role authenticated;
select public.admin_correct_listing(test.fix_id('f2'), ' Rättstavadgatan 2 ', null, null);
select test.assert(
	(select a -> 'correction' ->> 'from' = 'Felstavadgatan 2' and a ->> 'address' = 'Rättstavadgatan 2'
		from jsonb_array_elements(public.admin_find_listings('felstavadgatan')) a),
	'found by what the source calls it, with the correction'
);
reset role;
select test.fix_fetch('fca1', jsonb_build_array(
	test.fix_item('f1', 'Lagagatan 4A'),
	test.fix_item('f2', 'Felstavadgatan 2', '{"lat": 55.1, "lng": 14.1, "rent_sek": 9000}')
));
select test.assert(test.fix_at('f2') = 'Rättstavadgatan 2@55.1,14.1', 'the address is kept');

-- Undone: back to the source, and the shared answer goes too.
set role authenticated;
select public.admin_correct_listing(test.fix_id('f1'), null, null, null);
select public.admin_correct_listing(test.fix_id('f2'), 'Felstavadgatan 2', null, null);
-- Nothing to undo leaves no row in the log.
select public.admin_correct_listing(test.fix_id('f2'), null, null, null);
reset role;
select test.assert(test.fix_at('f1') = 'Lagagatan 4A@none Lagagatan 4A@none', 'the position is gone');
select test.assert(test.fix_at('f2') = 'Felstavadgatan 2@55.1,14.1', 'the source''s address is back');
select test.assert(
	not exists (select 1 from public.geocoded_address where address_key = 'lagagatan 4a'),
	'the address is looked up again'
);
select test.assert(
	(select array_agg(action order by created_at, action) from public.admin_action
		where target_id in (test.fix_id('f1')::text, test.fix_id('f2')::text))
		= array['correct_listing', 'correct_listing', 'undo_listing_correction', 'undo_listing_correction'],
	'each change is logged once'
);

-- A new address from the source drops the correction.
set role authenticated;
select public.admin_correct_listing(test.fix_id('f1'), 'Lagagatan 6', 55.5, 14.3);
reset role;
select test.fix_fetch('fca1', jsonb_build_array(test.fix_item('f1', 'Nygatan 8')));
select test.assert(test.fix_at('f1') like 'Nygatan 8@none %', 'the source''s new address wins');
select test.assert(
	(select corrected_at is null and corrected_lat is null from public.listing where id = test.fix_id('f1')),
	'the correction is gone'
);

-- A home entered by hand is the member's own.
insert into public.listing (household_id, title, address, area, created_by)
values ('00000000-0000-0000-0000-00000000fca1', 'Egen', 'Egnagatan 1', 'Simrishamn',
	'00000000-0000-0000-0000-00000000fc01');
select id as own from public.listing where address = 'Egnagatan 1' \gset
set role authenticated;
select test.assert_raises(
	format('select public.admin_correct_listing(%L, null, 55.5, 14.3)', :'own'),
	'entered_by_hand', 'a home entered by hand is not corrected here'
);
reset role;
select set_config('request.jwt.claims', '', false);
