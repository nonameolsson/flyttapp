-- Tests for the admin role and the admin_* functions. Runs after the other
-- tests: Alice and Bob share a household, Carol has her own. Alice becomes the
-- admin. All names and addresses here are made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Nobody can make themselves an admin through the API.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(not public.is_admin(), 'a member is not an admin by default');
select test.assert_raises(
	$$insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-00000000000a')$$,
	'permission denied',
	'members cannot make themselves admins'
);
select test.assert_raises('select public.admin_overview()', 'not_admin', 'non-admins cannot read the overview');
select test.assert_raises('select public.admin_accounts()', 'not_admin', 'non-admins cannot list accounts');
select test.assert_raises('select public.admin_health()', 'not_admin', 'non-admins cannot read the health check');
select test.assert_raises(
	$$select public.admin_create_household('Nytt hushåll', 'new@example.com')$$,
	'not_admin',
	'non-admins cannot start households'
);
select test.assert((select count(*) from public.alert_run) = 0, 'non-admins see no alert runs');
reset role;

set role anon;
select test.assert_raises('select public.is_admin()', 'permission denied', 'anon cannot ask');
reset role;

-- Granting the first admin is one line of SQL, as the migration header says.
insert into public.app_admin (user_id) select id from public.profile where email = 'alice@example.com';
insert into public.alert_run (members, sent, held, failed, removed_subscriptions)
values (2, 1, 0, 0, 0);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(public.is_admin(), 'Alice is an admin');
select test.assert((select count(*) from public.alert_run) = 1, 'admins read alert runs');
select test.assert(
	jsonb_array_length(public.admin_overview()) >= 2,
	'the overview lists every household, not only the admin''s'
);
select test.assert(
	exists (
		select 1 from jsonb_array_elements(public.admin_overview()) h
		where h -> 'members' @> '[{"email": "carol@example.com"}]'
	),
	'the overview shows members of other households'
);
select test.assert(
	jsonb_typeof(public.admin_accounts()) = 'array'
		and not exists (
			select 1 from jsonb_array_elements(public.admin_accounts()) a
			where a ->> 'email' in ('alice@example.com', 'carol@example.com')
		),
	'accounts lists only people without a household'
);
select test.assert(
	(public.admin_health() ->> 'migrations') is null
		and public.admin_health() -> 'cron_jobs' = '[]'::jsonb,
	'the health check copes without the Supabase schemas'
);
-- Admins still see only their own household's listings.
select test.assert(
	not exists (
		select 1 from public.listing where household_id <> private.current_household_id()
	),
	'admins do not see other households'' listings'
);

-- Starting a household for a new person.
select test.assert(
	public.admin_create_household('Nytt hushåll', 'New@Example.com') ->> 'result' = 'invited',
	'a new address is invited'
);
reset role;
select test.assert(
	exists (
		select 1 from public.household_invitation i
		join public.household h on h.id = i.household_id
		where i.email = 'new@example.com' and h.name = 'Nytt hushåll' and i.accepted_at is null
	),
	'the invitation belongs to the new household'
);
set role authenticated;
select test.assert_raises(
	$$select public.admin_create_household('Igen', 'new@example.com')$$,
	'already_invited',
	'an address with an open invitation is refused'
);
select test.assert_raises(
	$$select public.admin_create_household('Igen', 'carol@example.com')$$,
	'in_other_household',
	'someone already in a household is refused'
);
select test.assert_raises(
	$$select public.admin_create_household(' ', 'x@example.com')$$,
	'name_required',
	'a household needs a name'
);
select test.assert_raises(
	$$select public.admin_create_household('x', 'not-an-email')$$,
	'invalid_email',
	'the address must look like one'
);

-- Search areas in any household.
reset role;
select set_config('test.new_household', (select id::text from public.household where name = 'Nytt hushåll'), false);
set role authenticated;
select public.admin_add_search_area(
	current_setting('test.new_household')::uuid,
	'Påhittstad', 58.4, 15.6, 'se/pahittstad', array['simrishamns_bostader']
);
select test.assert(
	exists (
		select 1 from jsonb_array_elements(public.admin_overview()) h
		where h ->> 'name' = 'Nytt hushåll' and h -> 'areas' @> '[{"name": "Påhittstad"}]'
	),
	'admins add areas to other households'
);
select test.assert_raises(
	$$select public.admin_add_search_area(gen_random_uuid(), 'x', 55, 14, null, null)$$,
	'not_found',
	'the household must exist'
);
select test.assert_raises(
	$$select public.admin_add_search_area(
		current_setting('test.new_household')::uuid, 'x', 95, 14, null, null)$$,
	'search_area_center_lat_check',
	'the table checks still apply'
);
-- Editing an area keeps its id and stamps the household as changed.
reset role;
update public.household set areas_changed_at = '2000-01-01'
where id = current_setting('test.new_household')::uuid;
select set_config('test.area', (select id::text from public.search_area where name = 'Påhittstad'), false);
set role authenticated;
select public.admin_update_search_area(
	current_setting('test.area')::uuid, ' Påhittstad ', 58.5, 15.7, 'se/annanstad', array[]::text[]
);
reset role;
select test.assert(
	(select qasa_area = 'se/annanstad' and landlords = '{}' and center_lat = 58.5 and name = 'Påhittstad'
		from public.search_area where id = current_setting('test.area')::uuid),
	'admins edit areas in other households, keeping the id'
);
select test.assert(
	(select areas_changed_at > '2000-01-01' from public.household
		where id = current_setting('test.new_household')::uuid),
	'editing an area marks the household''s areas as changed'
);
set role authenticated;
select public.admin_update_search_area(
	current_setting('test.area')::uuid, 'simrishamn', 55.56, 14.35, null, null
);
reset role;
select test.assert(
	(select a.town_id is not null and t.name = 'Simrishamn' and a.qasa_area is null
		from public.search_area a join public.town t on t.id = a.town_id
		where a.id = current_setting('test.area')::uuid),
	'a renamed area is linked to the town of its new name'
);
set role authenticated;
select public.admin_update_search_area(
	current_setting('test.area')::uuid, 'Påhittstad', 58.4, 15.6, null, null
);
reset role;
select id as smaller_town, name as shared_name from public.town
where lower(name) in (select lower(name) from public.town group by lower(name) having count(*) > 1)
order by population, id limit 1 \gset
set role authenticated;
select public.admin_update_search_area(
	current_setting('test.area')::uuid, :'shared_name', 58.4, 15.6, null, null, :smaller_town
);
select test.assert(
	exists (
		select 1 from jsonb_array_elements(public.admin_overview()) h, jsonb_array_elements(h -> 'areas') a
		where a ->> 'id' = current_setting('test.area') and (a ->> 'town_id')::int = :smaller_town
	),
	'a town picked in the form is kept, though a larger one has the same name'
);
select public.admin_update_search_area(
	current_setting('test.area')::uuid, 'Påhittstad', 58.4, 15.6, null, null
);
select test.assert_raises(
	$$select public.admin_update_search_area(gen_random_uuid(), 'x', 55, 14, null, null)$$,
	'not_found',
	'the area must exist'
);
select test.assert_raises(
	$$select public.admin_update_search_area(current_setting('test.area')::uuid, 'x', 95, 14, null, null)$$,
	'search_area_center_lat_check',
	'the table checks apply to edits too'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.admin_update_search_area(current_setting('test.area')::uuid, 'x', 55, 14, null, null)$$,
	'not_admin',
	'non-admins cannot edit other households'' areas'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.admin_remove_search_area(
	(select (a ->> 'id')::uuid
		from jsonb_array_elements(public.admin_overview()) h, jsonb_array_elements(h -> 'areas') a
		where a ->> 'name' = 'Påhittstad')
);
reset role;
select test.assert(
	not exists (select 1 from public.search_area where name = 'Påhittstad'),
	'admins remove areas'
);
set role authenticated;

-- Removing households: only those without members.
select test.assert_raises(
	$$select public.admin_remove_household(private.current_household_id())$$,
	'household_has_members',
	'a household with members cannot be removed'
);
select public.admin_remove_household(current_setting('test.new_household')::uuid);
reset role;
select test.assert(
	not exists (select 1 from public.household where name = 'Nytt hushåll')
		and not exists (select 1 from public.household_invitation where email = 'new@example.com'),
	'an empty household and its invitation are removed'
);

-- The invited person joins when their account is created; an account without
-- a household joins at once.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.admin_create_household('Inbjudna', 'erin@example.com');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e0', 'erin@example.com');
select test.assert(
	(select h.name from public.profile p join public.household h on h.id = p.household_id
		where p.id = '00000000-0000-0000-0000-0000000000e0') = 'Inbjudna',
	'the invited person joins the new household'
);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f0', 'frank@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	public.admin_create_household('Franks', 'frank@example.com') ->> 'result' = 'joined',
	'an account without a household joins at once'
);
reset role;
select test.assert(
	(select household_id is not null from public.profile where email = 'frank@example.com'),
	'Frank is in the new household'
);

-- Bob, in the admin's household, is still not an admin.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(not public.is_admin(), 'sharing a household does not make you an admin');
select test.assert((select count(*) from public.app_admin) = 0, 'non-admins cannot read the admin list');
reset role;
