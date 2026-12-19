-- Tests for fetching right away when search areas change (spec 7.10).
-- Runs after 50_search_areas.sql: Alice (household with Bob) has areas,
-- Carol has her own household. All places here are made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Start from a household whose areas were just fetched.
select public.claim_area_refresh();
select test.assert(
	not public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'nothing to claim right after a fetch'
);

-- A new area is due for a fetch.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.search_area (name, center_lat, center_lng, qasa_area)
values ('Nyby', 59.3, 18.0, 'se/nyby');
select test.assert(
	(select areas_changed_at > areas_fetched_at from public.household
		where id = private.current_household_id()),
	'adding an area stamps the household'
);
select test.assert_raises(
	$$update public.household set areas_fetched_at = now()$$,
	'permission denied',
	'members cannot mark their areas as fetched'
);
select test.assert_raises(
	$$select public.claim_area_refresh(private.current_household_id())$$,
	'permission denied',
	'members cannot claim a fetch themselves'
);
reset role;

-- The fetch claims it once; a second tab finds nothing to do.
select test.assert(
	public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'a changed household is claimed'
);
select test.assert(
	not public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'a claimed household is not claimed twice'
);

-- Changing what is searched and removing an area are due again; moving the
-- center only changes scoring.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
update public.search_area set center_lat = 59.4 where name = 'Nyby';
reset role;
select test.assert(
	not public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'moving the center needs no fetch'
);

set role authenticated;
update public.search_area set qasa_area = 'se/annanby', name = 'Annanby' where name = 'Nyby';
reset role;
select test.assert(
	public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'changing an area''s town is due'
);

set role authenticated;
delete from public.search_area where name = 'Annanby';
reset role;
select test.assert(
	public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000a')),
	'removing an area is due'
);

-- Alice's changes do not make Carol's household due.
select test.assert(
	not public.claim_area_refresh(
		(select household_id from public.profile where id = '00000000-0000-0000-0000-00000000000c')),
	'another household is not due'
);
