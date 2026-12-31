-- Tests for the log of admin actions (issue #122): private.log_admin_action(),
-- public.admin_actions() and the rows the admin_* functions leave. Runs in a
-- transaction that is rolled back. All names and addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

begin;

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000c21', 'logg.admin@example.com'),
	('00000000-0000-0000-0000-000000000c22', 'logg.member@example.com');
delete from public.app_admin;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000c21');
delete from public.admin_action;
-- One row past the year it is kept, dropped by the next action.
insert into public.admin_action (action, target_id, created_at)
values ('pause_source', 'gammal', now() - interval '13 months');

-- Members can neither read nor write the log, and their failed tries leave no row.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c22"}', false);
set role authenticated;
select test.assert_raises('select public.admin_actions()', 'not_admin', 'members cannot read the log');
select test.assert_raises(
	'select * from public.admin_action', 'permission denied', 'members cannot read the table'
);
select test.assert_raises(
	$$select private.log_admin_action('add_admin', 'x')$$, 'permission denied',
	'members cannot write to the log'
);
select test.assert_raises(
	$$select private.save_landlord('x', 'X', 'Y', null, true, null)$$, 'permission denied',
	'members cannot save a landlord past the admin check'
);
select test.assert_raises(
	$$select public.admin_pause_source('boio')$$, 'not_admin', 'members cannot pause a source'
);
select public.create_household('Loggmedlem');
select public.suggest_landlord('Loggförslaget', 'Ystad', null) as suggestion \gset
select public.suggest_landlord('Loggförslag två', 'Ystad', null) as suggestion2 \gset
insert into public.listing (title, address, area, type, rooms, rent_sek, created_by)
values ('Logglyan', 'Loggatan 1', 'Ystad', 'apartment', 2, 8000, auth.uid());
reset role;
select id as listing from public.listing where address = 'Loggatan 1' \gset
insert into public.listing_source (listing_id, household_id, source, external_id, url)
select id, household_id, s, 'logg-1', 'https://example.com/' || s
from public.listing, unnest(array['qasa', 'boio']) s where address = 'Loggatan 1';
select id as source from public.listing_source where listing_id = :'listing' and source = 'boio' \gset

set role anon;
select test.assert_raises('select public.admin_actions()', 'permission denied', 'anon cannot read the log');
reset role;

-- The admin does one of everything.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c21"}', false);
set role authenticated;
select public.admin_create_household('Logghushållet', 'logg.new@example.com') ->> 'household_id' as household \gset
select public.admin_add_search_area(:'household', 'Loggby', 55.6, 14.1, null, '{}') as area \gset
select public.admin_update_search_area(:'area', 'Loggby', 55.7, 14.1, null, '{}');
select test.assert(
	public.admin_actions() -> 0 ->> 'action' in ('add_search_area', 'update_search_area', 'create_household')
		and exists (
			select 1 from jsonb_array_elements(public.admin_actions()) a
			where a ->> 'action' = 'update_search_area' and a ->> 'target_name' = 'Loggby'
				and a ->> 'household_name' = 'Logghushållet'
				and a ->> 'admin_name' = 'logg.admin@example.com'
		),
	'the log names the admin, the area and its household'
);
select public.admin_remove_search_area(:'area');
select public.admin_remove_search_area(:'area');
select public.admin_cancel_invitation('logg.new@example.com');
select public.admin_remove_household(:'household');
select public.admin_save_landlord('loggvard', 'Loggvärden', 'Ystad', null, true);
select public.admin_save_landlord('loggvard', 'Loggvärden AB', 'Ystad', null, false);
select public.admin_add_suggested_landlord(:'suggestion', 'loggforslag', 'Loggförslaget', 'Ystad', null);
select public.admin_decline_landlord_suggestion(:'suggestion2');
select public.admin_remove_landlord('loggvard');
select public.admin_remove_listing(:'listing');
select public.admin_restore_listing(:'listing');
select public.admin_split_listing_source(:'source');
select public.admin_add_admin('logg.member@example.com');
select public.admin_remove_admin('00000000-0000-0000-0000-000000000c22');
select public.admin_set_ai_enabled(false);
select public.admin_pause_source('qasa', 'Hemlig anledning');
select public.admin_resume_source('qasa');
select public.admin_resume_source('qasa');
select test.assert_raises(
	$$select public.admin_remove_admin('00000000-0000-0000-0000-000000000c21')$$, 'last_admin',
	'a refused action still fails'
);
select public.admin_actions(100) as log \gset
select test.assert(
	jsonb_array_length(public.admin_actions(5)) = 5
		and public.admin_actions(5, 5) -> 0 ->> 'id' = public.admin_actions(100) -> 5 ->> 'id'
		and public.admin_actions(100, 1000) = '[]'::jsonb,
	'the log is read a page at a time'
);
select public.export_my_data() as export \gset
reset role;

-- Each action once: doing nothing (a second remove or resume) and a refused
-- action leave no row, a suggestion added is one row, and the old row is gone.
select test.assert(
	(select array_agg(action order by action) from public.admin_action) = array[
		'add_admin', 'add_landlord', 'add_search_area', 'add_suggested_landlord', 'cancel_invitation',
		'create_household', 'decline_landlord_suggestion', 'pause_source', 'remove_admin',
		'remove_household', 'remove_landlord', 'remove_listing', 'remove_search_area',
		'restore_listing', 'resume_source', 'set_ai_enabled', 'split_listing', 'update_landlord',
		'update_search_area'
	],
	'every admin action is logged once'
);
select test.assert(
	(select bool_and(admin_id = '00000000-0000-0000-0000-000000000c21') from public.admin_action),
	'the log says which admin it was'
);
select test.assert(
	not exists (
		select 1 from public.admin_action a
		where a::text like '%@%' or a::text ilike '%logghush%' or a::text like '%Loggby%'
			or a::text like '%Hemlig%' or a::text like '%Logglyan%'
	),
	'the log holds no names, emails or reasons'
);
select test.assert(
	exists (
		select 1 from jsonb_array_elements(:'log'::jsonb) a
		where a ->> 'action' = 'remove_household' and a ->> 'target_id' = :'household'
			and a -> 'target_name' = 'null'::jsonb
	) and exists (
		select 1 from jsonb_array_elements(:'log'::jsonb) a
		where a ->> 'action' = 'decline_landlord_suggestion' and a ->> 'target_name' = 'Loggförslag två'
	) and exists (
		select 1 from jsonb_array_elements(:'log'::jsonb) a
		where a ->> 'action' = 'remove_listing' and a ->> 'target_name' = 'Logglyan'
			and a -> 'household_name' = 'null'::jsonb
	),
	'the list names what is left and never a listing''s household'
);

-- The admin's own data download: what they did and when, not to whom.
select test.assert(
	jsonb_array_length(:'export'::jsonb -> 'admin_action') = 19
		and :'export'::jsonb -> 'admin_action' -> 0 ? 'created_at'
		and not :'export'::jsonb -> 'admin_action' -> 0 ? 'target_id'
		and :'export' not like '%' || :'household' || '%',
	'an admin''s export holds their actions without the targets'
);

-- The log outlives the admin's account, without them.
delete from auth.users where id = '00000000-0000-0000-0000-000000000c21';
select test.assert(
	(select count(*) = 19 and bool_and(admin_id is null) from public.admin_action),
	'a deleted admin is no longer named in the log'
);

rollback;
