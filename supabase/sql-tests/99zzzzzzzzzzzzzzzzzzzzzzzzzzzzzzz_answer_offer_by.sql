-- Tests for the last day to answer an offer (spec 7.3, 7.7; issue #270).
-- Siri and Elis share a household. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000000f1', 'siri@example.com'),
	('00000000-0000-0000-0000-0000000000f2', 'elis@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000fe01', 'Svarshemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000fe01', display_name = 'Siri'
	where id = '00000000-0000-0000-0000-0000000000f1';
update public.profile set household_id = '00000000-0000-0000-0000-00000000fe01', display_name = 'Elis'
	where id = '00000000-0000-0000-0000-0000000000f2';
insert into public.listing (id, household_id, address, removed_at) values
	('00000000-0000-0000-0000-00000000fea1', '00000000-0000-0000-0000-00000000fe01', 'Svarsgatan 1', null),
	('00000000-0000-0000-0000-00000000fea2', '00000000-0000-0000-0000-00000000fe01', 'Svarsgatan 2', now() - interval '20 days');

-- The listings one member's reminders are worked out from, by address.
create function test.reminder_listing(p_user uuid, p_address text)
returns jsonb
language sql
as $$
	select x
	from jsonb_array_elements(public.pending_reminders()) r,
		jsonb_array_elements(r -> 'listings') x
	where r ->> 'user_id' = p_user::text and x ->> 'address' = p_address;
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1"}', false);
set role authenticated;

select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, answer_by)
		values ('00000000-0000-0000-0000-00000000fea1', 'saved', current_date + 3)$$,
	'listing_status_answer_by_check',
	'only an offer has a day to answer by'
);

-- An offer without a day is as before: nothing to remind of.
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0000-00000000fea1', 'offered');
reset role;
select test.assert(
	test.reminder_listing('00000000-0000-0000-0000-0000000000f1', 'Svarsgatan 1') is null,
	'an offer without a day is not considered for reminders'
);
delete from public.status_notice;

set role authenticated;
insert into public.listing_status (listing_id, status, answer_by)
	values ('00000000-0000-0000-0000-00000000fea1', 'offered', current_date + 3),
		('00000000-0000-0000-0000-00000000fea2', 'offered', current_date + 3);
reset role;

set role service_role;
select test.assert(
	(select test.reminder_listing(u.id, a.address) ->> 'answer_by' = (current_date + 3)::text
		from (values ('00000000-0000-0000-0000-0000000000f1'::uuid)) u(id),
			(values ('Svarsgatan 1')) a(address))
	and test.reminder_listing('00000000-0000-0000-0000-0000000000f2', 'Svarsgatan 1')
		->> 'answer_by' = (current_date + 3)::text,
	'both members are reminded of the day to answer by'
);
select test.assert(
	(select x ->> 'answer_by' = (current_date + 3)::text and x -> 'removed_at' = 'null'::jsonb
		from test.reminder_listing('00000000-0000-0000-0000-0000000000f1', 'Svarsgatan 2') x),
	'also when the source removed the home long ago, which is no longer news'
);
reset role;

-- The other member hears of the day, and what it was before.
update public.status_notice set created_at = created_at - interval '1 minute';
select test.assert(
	(select c ->> 'answer_by' = (current_date + 3)::text
			and c -> 'before' ->> 'status' = 'new'
			and c -> 'before' -> 'answer_by' = 'null'::jsonb
		from jsonb_array_elements(public.pending_status_notices('00000000-0000-0000-0000-00000000fea2')) r,
			jsonb_array_elements(r -> 'changes') c),
	'a change to an offer says the day'
);
delete from public.status_notice;

set role authenticated;
insert into public.listing_status (listing_id, status, answer_by)
	values ('00000000-0000-0000-0000-00000000fea1', 'offered', current_date + 5);
reset role;
update public.status_notice set created_at = created_at - interval '1 minute';
select test.assert(
	(select c ->> 'answer_by' = (current_date + 5)::text
			and c -> 'before' ->> 'answer_by' = (current_date + 3)::text
		from jsonb_array_elements(public.pending_status_notices('00000000-0000-0000-0000-00000000fea1')) r,
			jsonb_array_elements(r -> 'changes') c),
	'a moved day is told with the day before it'
);

-- The reminder and the in-app list take the new kind.
set role service_role;
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
	values ('00000000-0000-0000-0000-00000000fea1', '00000000-0000-0000-0000-0000000000f1',
		'answer', now(), 24);
insert into public.notification (user_id, kind, listing_id, title, body, url)
	values ('00000000-0000-0000-0000-0000000000f1', 'answer',
		'00000000-0000-0000-0000-00000000fea1', 'Svara', 'Svarsgatan 1', '/listings/x');
reset role;

-- The day is in the data download.
set role authenticated;
select test.assert(
	(select bool_or(s ->> 'answer_by' = (current_date + 5)::text)
		from jsonb_array_elements(public.export_my_data() -> 'listing') l,
			jsonb_array_elements(l -> 'listing_status') s),
	'the day is exported with the status history'
);
reset role;

-- Declined: no more reminders.
set role authenticated;
insert into public.listing_status (listing_id, status)
	values ('00000000-0000-0000-0000-00000000fea1', 'declined');
reset role;
select test.assert(
	test.reminder_listing('00000000-0000-0000-0000-0000000000f1', 'Svarsgatan 1') is null,
	'a declined offer is not reminded of'
);
delete from public.status_notice;
