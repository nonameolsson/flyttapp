-- Tests for keeping a new area's first listings quiet and for the kept
-- fetches an area refresh reuses (spec 7.10). Runs after the other tests:
-- Carol has her own household. All places here are made up.

\set ON_ERROR_STOP on
\set QUIET on

create temp table carol as
select household_id as id from public.profile where id = '00000000-0000-0000-0000-00000000000c';
grant select on carol to service_role;

-- What Carol would be alerted about before her areas change.
create temp table before_refresh as
select l.id from public.listing l where l.household_id = (select id from carol);
grant select on before_refresh to service_role;

-- Her areas change, the refresh is claimed and brings in a new listing.
update public.household set areas_changed_at = now() where id = (select id from carol);
set role service_role;
select test.assert(public.claim_area_refresh((select id from carol)), 'the refresh is claimed');
select public.ingest_listings('boio', '[
	{"external_id": "nyby-1", "url": "https://example.com/nyby-1", "address": "Nygatan 1",
	 "area": "Nyby", "type": "apartment", "rooms": 2, "rent_sek": 7000}
]'::jsonb, (select id from carol));
select test.assert(
	public.skip_area_refresh_alerts((select id from carol)) = 1,
	'only the listing the refresh brought in is marked'
);
reset role;
select test.assert(
	(select alerts_skipped from public.listing
		where household_id = (select id from carol) and address = 'Nygatan 1'),
	'the new area''s listing is kept quiet'
);
select test.assert(
	not exists (
		select 1 from public.listing
		where id in (select id from before_refresh) and alerts_skipped
	),
	'listings from before the refresh can still alert'
);
set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_alerts()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Nygatan 1'
	),
	'a quiet listing alerts no one'
);
reset role;

-- Only the server reads and writes the kept fetches.
set role service_role;
insert into public.source_fetch (source, key, listings) values ('boio', 'nyby', '[]');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert_raises(
	'select * from public.source_fetch',
	'permission denied',
	'members cannot read kept fetches'
);
select test.assert_raises(
	$$select public.skip_area_refresh_alerts(private.current_household_id())$$,
	'permission denied',
	'members cannot mark listings quiet'
);
reset role;
