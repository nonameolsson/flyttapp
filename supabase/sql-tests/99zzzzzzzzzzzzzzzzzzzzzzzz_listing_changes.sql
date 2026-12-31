-- Tests for what a source changed about a home (issue #219, spec 7.2, 7.4).
-- Maj and Nils share a household, Olof has another. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000000e1', 'maj@example.com'),
	('00000000-0000-0000-0000-0000000000e2', 'nils@example.com'),
	('00000000-0000-0000-0000-0000000000e3', 'olof@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000ee01', 'Prishemmet'),
	('00000000-0000-0000-0000-00000000ee02', 'Grannhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000ee01'
	where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
update public.profile set household_id = '00000000-0000-0000-0000-00000000ee02'
	where id = '00000000-0000-0000-0000-0000000000e3';

-- One fetch of one home from a source, for Maj's and Nils's household.
create function test.fetch(p_source text, p_item jsonb)
returns void
language sql
as $$
	select public.ingest_listings(
		p_source,
		case when p_item is null then '[]'::jsonb
			else jsonb_build_array('{"external_id": "p1", "address": "Prisgatan 1", "rooms": 3, "size_m2": 70}'::jsonb || p_item)
		end,
		'00000000-0000-0000-0000-00000000ee01'
	);
$$;
-- The home's changes in the order they were made: "rent_sek:9800>9200".
create function test.changes()
returns text
language sql
as $$
	select coalesce(string_agg(c.field || ':' || c.old_value || '>' || coalesce(c.new_value, ''), ' '
		order by c.changed_at, c.field), '')
	from public.listing_change c
	where c.household_id = '00000000-0000-0000-0000-00000000ee01' and c.field <> 'returned';
$$;
create function test.returns()
returns bigint
language sql
as $$
	select count(*) from public.listing_change
	where household_id = '00000000-0000-0000-0000-00000000ee01' and field = 'returned';
$$;
-- What one member is to be told.
create function test.pending(p_user uuid)
returns jsonb
language sql
as $$
	select coalesce((
		select r -> 'homes' from jsonb_array_elements(public.pending_listing_changes()) r
		where r ->> 'user_id' = p_user::text
	), '[]'::jsonb);
$$;

-- ---------------------------------------------------------------------------
-- What counts as a change
-- ---------------------------------------------------------------------------

select test.fetch('qasa', '{"rent_sek": 9800}');
select test.fetch('qasa', '{"rent_sek": 9800, "available_from": "2027-03-01", "closes_at": "2027-01-20"}');
select test.assert(test.changes() = '', 'a new home, the same rent and values filled in are not changes');

select test.fetch('qasa', '{"rent_sek": 9200, "available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.assert(
	test.changes() = 'available_from:2027-03-01>2027-04-01 closes_at:2027-01-20>2027-01-25 rent_sek:9800>9200',
	'the rent and both dates are recorded when the source changes them'
);
delete from public.listing_change;

-- A value the source leaves out for a while.
select test.fetch('qasa', '{"available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.fetch('qasa', '{"rent_sek": 9200, "available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.assert(test.changes() = '', 'a rent left out and stated again is no change');
select test.fetch('qasa', '{"available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.fetch('qasa', '{"rent_sek": 9000, "available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.assert(test.changes() = 'rent_sek:9200>9000', 'a rent left out and stated anew is a change');
delete from public.listing_change;

-- A second source of the same home fills gaps only, then takes over.
select test.fetch('boio', '{"rent_sek": 9100}');
select test.fetch('boio', '{"rent_sek": 9150}');
select test.assert(
	(select count(*) = 1 from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01')
		and test.changes() = '',
	'a source merged into the home, or one that is not the main source, changes nothing'
);
select test.fetch('qasa', null);
select test.fetch('boio', '{"rent_sek": 9150}');
select test.assert(
	(select rent_sek = 9150 from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01')
		and test.changes() = '',
	'another source taking over the home is no change'
);
select test.fetch('boio', '{"rent_sek": 8900}');
select test.assert(test.changes() = 'rent_sek:9150>8900', 'what that source then changes is one');
delete from public.listing_change;

-- An admin splits the sources: the new listing starts with the other's values.
select test.fetch('qasa', '{"rent_sek": 9000, "available_from": "2027-04-01", "closes_at": "2027-01-25"}');
delete from public.listing_change;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-0000000000e3') on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e3"}', false);
select public.admin_split_listing_source(id) from public.listing_source
	where source = 'boio' and household_id = '00000000-0000-0000-0000-00000000ee01';
delete from public.app_admin where user_id = '00000000-0000-0000-0000-0000000000e3';
select test.fetch('boio', '{"rent_sek": 8900}');
select test.fetch('qasa', '{"rent_sek": 9000, "available_from": "2027-04-01", "closes_at": "2027-01-25"}');
select test.assert(
	(select count(*) = 2 from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01')
		and test.changes() = '' and test.returns() = 0,
	'a split by an admin is no change'
);
delete from public.listing l using public.listing_source s
	where s.listing_id = l.id and s.source = 'boio'
		and l.household_id = '00000000-0000-0000-0000-00000000ee01';

-- A day the member confirmed stays, and the source's own says nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
set role authenticated;
select public.set_listing_last_day(id, '2027-01-28') from public.listing where address = 'Prisgatan 1';
reset role;
select test.fetch('qasa', '{"rent_sek": 9000, "available_from": "2027-04-01", "closes_at": "2027-01-30"}');
select test.assert(
	(select closes_at = '2027-01-28' from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01')
		and test.changes() = '',
	'a confirmed last day is not a change, nor what the source says after it'
);

-- "Från 1 mars" without a year is read as next year's once the day has passed.
update public.listing set available_from = current_date - 1
	where household_id = '00000000-0000-0000-0000-00000000ee01';
update public.listing_source set stated_available_from = current_date - 1
	where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.fetch('qasa', jsonb_build_object(
	'rent_sek', 9000, 'available_from', (current_date - 1 + interval '1 year')::date
));
select test.assert(test.changes() = '', 'a passed day read as next year''s is no change');

-- ---------------------------------------------------------------------------
-- Back again
-- ---------------------------------------------------------------------------

select test.fetch('qasa', null);
update public.listing set removed_at = now() - interval '23 hours'
	where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.fetch('qasa', '{"rent_sek": 9000}');
select test.assert(test.returns() = 0, 'a home away for less than a day says nothing');

select test.fetch('qasa', null);
update public.listing set removed_at = now() - interval '25 hours'
	where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.fetch('qasa', '{"rent_sek": 8800}');
select test.assert(
	test.returns() = 1 and test.changes() = 'rent_sek:9000>8800',
	'a home away for longer is back, and what changed meanwhile is recorded too'
);
select test.fetch('qasa', '{"rent_sek": 8800}');
select test.assert(test.returns() = 1, 'it is back once');

-- Marked removed by an admin: the fetch never brings it back.
delete from public.listing_change;
update public.listing set removed_by_admin_at = now() - interval '2 days', removed_at = now() - interval '2 days'
	where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.fetch('qasa', '{"rent_sek": 8800}');
select test.assert(test.returns() = 0, 'a home an admin removed is not back');
update public.listing set removed_by_admin_at = null where household_id = '00000000-0000-0000-0000-00000000ee01';

-- Back because the household searches the area again.
select test.fetch('qasa', '{"rent_sek": 8700}');
select test.assert(test.returns() = 1, 'without the admin''s mark it is back');
-- The refresh marks the household as fetched before it asks the sources.
update public.household set areas_fetched_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-00000000ee01';
select public.skip_area_refresh_alerts('00000000-0000-0000-0000-00000000ee01');
select test.assert(
	test.returns() = 0 and test.changes() = 'rent_sek:8800>8700',
	'an area change brings homes back quietly, but a new rent is still news'
);
delete from public.listing_change;

-- ---------------------------------------------------------------------------
-- What to tell, and whom
-- ---------------------------------------------------------------------------

select test.fetch('qasa', '{"rent_sek": 8600}');
select test.assert(
	public.pending_listing_changes() = '[]'::jsonb,
	'a home nobody has saved is recorded but not told'
);

-- Saved after the change: they saw the new rent when they saved it.
insert into public.listing_status (listing_id, household_id, status, changed_by, changed_at)
	select id, household_id, 'saved', '00000000-0000-0000-0000-0000000000e1', now() + interval '1 second'
	from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(
	public.pending_listing_changes() = '[]'::jsonb,
	'a change from before the home was saved is not told'
);
update public.listing_status set changed_at = now() - interval '1 day'
	where household_id = '00000000-0000-0000-0000-00000000ee01';

set role service_role;
select test.assert(
	(select jsonb_agg(r ->> 'user_id' order by r ->> 'user_id')
		from jsonb_array_elements(public.pending_listing_changes()) r)
		= '["00000000-0000-0000-0000-0000000000e1", "00000000-0000-0000-0000-0000000000e2"]'::jsonb,
	'both members are told, and no one else'
);
reset role;
select test.assert(
	(select jsonb_array_length(h) = 1
			and h -> 0 -> 'listing' ->> 'address' = 'Prisgatan 1'
			and jsonb_array_length(h -> 0 -> 'changes') = 1
			and h -> 0 -> 'changes' -> 0 ->> 'field' = 'rent_sek'
			and h -> 0 -> 'changes' -> 0 ->> 'old_value' = '8700'
			and h -> 0 -> 'changes' -> 0 ->> 'new_value' = '8600'
		from test.pending('00000000-0000-0000-0000-0000000000e1') h),
	'with the home and what changed'
);

insert into public.listing_change_notice (change_id, user_id)
	select id, '00000000-0000-0000-0000-0000000000e1' from public.listing_change;
select test.assert(
	test.pending('00000000-0000-0000-0000-0000000000e1') = '[]'::jsonb
		and jsonb_array_length(test.pending('00000000-0000-0000-0000-0000000000e2')) = 1,
	'a member is told once, each on their own'
);

-- A new last day: until they have applied, and not when a reminder has told it.
insert into public.listing_change (listing_id, household_id, field, old_value, new_value)
	select id, household_id, 'closes_at', '2027-01-28', '2027-01-25'
	from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(
	jsonb_array_length(test.pending('00000000-0000-0000-0000-0000000000e1') -> 0 -> 'changes') = 1,
	'a new last day is told while the home is saved'
);
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours, sent_at)
	select id, '00000000-0000-0000-0000-0000000000e1', 'deadline', '2027-01-25T23:00:00Z', 24, now()
	from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(
	test.pending('00000000-0000-0000-0000-0000000000e1') = '[]'::jsonb
		and jsonb_array_length(test.pending('00000000-0000-0000-0000-0000000000e2') -> 0 -> 'changes') = 2,
	'not to a member whose reminder just told it'
);
insert into public.listing_status (listing_id, household_id, status, changed_by)
	select id, household_id, 'applied', '00000000-0000-0000-0000-0000000000e1'
	from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(
	(select jsonb_array_length(h -> 0 -> 'changes') = 1 and h -> 0 -> 'changes' -> 0 ->> 'field' = 'rent_sek'
		from test.pending('00000000-0000-0000-0000-0000000000e2') h),
	'nor once they have applied, while a new rent still is'
);
delete from public.listing_status
	where household_id = '00000000-0000-0000-0000-00000000ee01' and status = 'applied';
delete from public.reminder where kind = 'deadline' and user_id = '00000000-0000-0000-0000-0000000000e1';
delete from public.listing_change where field = 'closes_at';

insert into public.listing_hidden (listing_id, household_id)
	select id, household_id from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(public.pending_listing_changes() = '[]'::jsonb, 'a hidden home is left out');
delete from public.listing_hidden where household_id = '00000000-0000-0000-0000-00000000ee01';

update public.listing set removed_at = now() where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(public.pending_listing_changes() = '[]'::jsonb, 'a home that is gone again is left out');
update public.listing set removed_at = null where household_id = '00000000-0000-0000-0000-00000000ee01';

insert into public.listing_status (listing_id, household_id, status, changed_by)
	select id, household_id, 'declined', '00000000-0000-0000-0000-0000000000e1'
	from public.listing where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(public.pending_listing_changes() = '[]'::jsonb, 'a home they said no to is left out');
delete from public.listing_status
	where household_id = '00000000-0000-0000-0000-00000000ee01' and status = 'declined';

update public.listing_change set changed_at = now() - interval '4 days';
update public.listing_status set changed_at = now() - interval '5 days'
	where household_id = '00000000-0000-0000-0000-00000000ee01';
select test.assert(public.pending_listing_changes() = '[]'::jsonb, 'an old change is no longer news');

-- ---------------------------------------------------------------------------
-- Who can read and write
-- ---------------------------------------------------------------------------

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2"}', false);
set role authenticated;
select test.assert((select count(*) from public.listing_change) = 1, 'a member reads the household''s changes');
select test.assert_raises('delete from public.listing_change', 'permission denied', 'members cannot change the history');
select test.assert_raises('select * from public.listing_change_notice', 'permission denied', 'members cannot read what was told');
select test.assert_raises('select public.pending_listing_changes()', 'permission denied', 'members cannot read what is to be sent');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e3"}', false);
select test.assert((select count(*) from public.listing_change) = 0, 'another household sees none of them');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1"}', false);
select test.assert(
	(select e -> 'listing' -> 0 -> 'listing_change' -> 0 ->> 'new_value' = '8600'
			and jsonb_array_length(e -> 'listing_change_notice') = 1
		from public.export_my_data() e),
	'the data download holds the changes and what the member was told'
);
reset role;

insert into public.notification (user_id, kind, title, body, url, change_id)
	select '00000000-0000-0000-0000-0000000000e1', 'listing_change', 'x', '', '/', id
	from public.listing_change limit 1;
insert into public.job_run (run_id, stage, started_at, finished_at, counts)
	values (gen_random_uuid(), 'listing_changes', now(), now(), '{}');
select test.assert(true, 'listing_change and listing_changes are allowed');

drop function test.fetch(text, jsonb);
drop function test.changes();
drop function test.returns();
drop function test.pending(uuid);
