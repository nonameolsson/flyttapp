-- Tests for the landlord catalog and suggestions (spec 7.10). Runs after the
-- admin tests: Alice is an admin, Bob shares her household, Carol has her own
-- and is not an admin. All names and addresses here are made up.

\set ON_ERROR_STOP on
\set QUIET on

set role anon;
select test.assert_raises('select * from public.landlord', 'permission denied', 'anon cannot read landlords');
reset role;

-- Every member reads the catalog, which starts with the landlord already in use.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	exists (select 1 from public.landlord where id = 'simrishamns_bostader'),
	'the catalog starts with Simrishamns Bostäder'
);
select test.assert_raises(
	$$insert into public.landlord (id, name, municipality) values ('fake_ab', 'Fake AB', 'Ystad')$$,
	'permission denied',
	'members cannot add landlords directly'
);
select test.assert_raises(
	$$select public.admin_save_landlord('fake_ab', 'Fake AB', 'Ystad', null, true)$$,
	'not_admin',
	'non-admins cannot add landlords'
);
select test.assert_raises(
	'select public.admin_landlord_suggestions()', 'not_admin', 'non-admins cannot read all suggestions'
);

-- A search area only takes landlords from the catalog.
insert into public.search_area (name, center_lat, center_lng, qasa_area, landlords)
values ('Simrishamn', 55.5565, 14.3532, 'se/simrishamn', array['simrishamns_bostader']);
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng, landlords)
		values ('Ystad', 55.43, 13.82, array['made_up'])$$,
	'unknown_landlord',
	'an unknown landlord is refused'
);

-- Carol suggests a missing landlord; only her household sees it.
select public.suggest_landlord(' Ystadbostäder ', 'Ystad', 'https://example.se');
select test.assert(
	(select name = 'Ystadbostäder' and status = 'pending' and suggested_by = auth.uid()
		from public.landlord_suggestion),
	'a suggestion is saved trimmed and pending'
);
select test.assert_raises(
	$$select public.suggest_landlord('X', 'Ystad', 'ftp://example.se')$$,
	'check constraint',
	'a website must be a web address'
);
select test.assert_raises(
	$$update public.landlord_suggestion set status = 'added'$$,
	'permission denied',
	'members cannot decide their own suggestions'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.landlord_suggestion) = 0,
	'other households do not see the suggestion'
);
reset role;

-- Alice, the admin, adds it to the catalog with a corrected name.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select count(*) from jsonb_array_elements(public.admin_landlord_suggestions())) = 1,
	'the admin sees pending suggestions from every household'
);
select public.admin_add_suggested_landlord(
	(select (s ->> 'id')::uuid from jsonb_array_elements(public.admin_landlord_suggestions()) s),
	'ystads_bostader', 'Ystads Bostäder', 'Ystad', 'https://example.se', false
);
select test.assert(
	exists (select 1 from public.landlord where id = 'ystads_bostader' and name = 'Ystads Bostäder'),
	'adding a suggestion puts it in the catalog'
);
select test.assert(
	jsonb_array_length(public.admin_landlord_suggestions()) = 0,
	'an added suggestion is no longer pending'
);
select test.assert_raises(
	$$select public.admin_save_landlord('ystads_bostader', 'Igen', 'Ystad', null, true)$$,
	'landlord_exists',
	'a landlord id is used once'
);
select public.admin_save_landlord('ystads_bostader', 'Ystads Bostäder AB', 'Ystad', null, false);
select test.assert(
	(select name = 'Ystads Bostäder AB' and website is null from public.landlord where id = 'ystads_bostader'),
	'an admin can edit a landlord'
);
select test.assert(
	(public.admin_landlord_usage() ->> 'simrishamns_bostader')::int >= 1,
	'usage counts the areas that use a landlord'
);
reset role;

-- Carol sees the outcome and turns the new landlord on.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select status = 'added' and landlord_id = 'ystads_bostader' from public.landlord_suggestion),
	'the household sees that its suggestion was added'
);
update public.search_area set landlords = array['simrishamns_bostader', 'ystads_bostader']
where name = 'Simrishamn';

-- A declined suggestion; pending ones can be withdrawn, decided ones cannot.
select public.suggest_landlord('Okänd AB', 'Ystad', null);
select public.suggest_landlord('Ångra AB', 'Ystad', null);
delete from public.landlord_suggestion where name = 'Ångra AB';
select test.assert(
	not exists (select 1 from public.landlord_suggestion where name = 'Ångra AB'),
	'a pending suggestion can be withdrawn'
);
delete from public.landlord_suggestion where status = 'added';
select test.assert(
	exists (select 1 from public.landlord_suggestion where status = 'added'),
	'a decided suggestion stays'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.admin_decline_landlord_suggestion(
	(select (s ->> 'id')::uuid from jsonb_array_elements(public.admin_landlord_suggestions()) s)
);
-- Removing a landlord turns it off in every area.
select public.admin_remove_landlord('ystads_bostader');
reset role;
select test.assert(
	not exists (select 1 from public.search_area where 'ystads_bostader' = any (landlords)),
	'a removed landlord is turned off in every area'
);
select test.assert(
	exists (select 1 from public.search_area where landlords = array['simrishamns_bostader']),
	'other landlords in the area stay on'
);
select test.assert(
	(select status = 'declined' from public.landlord_suggestion where name = 'Okänd AB'),
	'a declined suggestion is marked declined'
);

-- At most ten pending suggestions per household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select public.suggest_landlord('Hyresvärd ' || n, 'Ystad', null) from generate_series(1, 10) n;
select test.assert_raises(
	$$select public.suggest_landlord('En till', 'Ystad', null)$$,
	'too_many_suggestions',
	'a household has at most ten pending suggestions'
);
reset role;
