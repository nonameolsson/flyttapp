-- Tests for reminders for saved listings and viewings (spec 7.7).
-- Runs after 40_push_alerts.sql: Alice (household with Bob) has one push
-- subscription left, Bob and Carol have none (they are still included). All addresses are made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Settings: hours before must be 1 to 168, at most eight; 0 days is "off".
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
update public.user_preferences set reminder_hours_before = '{}', reminder_saved_days = 0;
select test.assert(
	(select reminder_saved_days = 0 and cardinality(reminder_hours_before) = 0
		from public.user_preferences),
	'reminders can be turned off'
);
select test.assert_raises(
	$$update public.user_preferences set reminder_hours_before = '{0}'$$,
	'check constraint',
	'zero hours before is refused'
);
select test.assert_raises(
	$$update public.user_preferences set reminder_hours_before = '{200}'$$,
	'check constraint',
	'more than a week before is refused'
);
update public.user_preferences set reminder_hours_before = '{24,2}', reminder_saved_days = 3;

-- Anyone signed in cannot read pending reminders or write the log.
select test.assert_raises(
	'select public.pending_reminders()',
	'permission denied',
	'members cannot read pending reminders'
);
select test.assert_raises(
	$$insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
		select id, auth.uid(), 'saved', now(), 72 from public.listing limit 1$$,
	'permission denied',
	'members cannot write reminders'
);

-- Alice saves Larmgatan 3, which closes in a few days.
insert into public.listing_status (listing_id, status)
select id, 'saved' from public.listing where address = 'Larmgatan 3';
reset role;
update public.listing set closes_at = current_date + 3, removed_at = null
	where address = 'Larmgatan 3'
		and household_id = (select household_id from public.profile
			where id = '00000000-0000-0000-0000-00000000000a');

set role service_role;
select test.assert(
	(select bool_or(x ->> 'status' = 'saved' and x ->> 'closes_at' = (current_date + 3)::text
			and jsonb_array_length(x -> 'sent') = 0)
		from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'
			and x ->> 'address' = 'Larmgatan 3'),
	'a saved listing is considered for Alice'
);
select test.assert(
	(select (r -> 'preferences' ->> 'reminder_saved_days')::int = 3
			and jsonb_array_length(r -> 'subscriptions') = 1
		from jsonb_array_elements(public.pending_reminders()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'),
	'Alice is included with her reminder settings and subscription'
);
select test.assert(
	(select r -> 'subscriptions' = '[]'::jsonb
		and jsonb_array_length(r -> 'listings') >= 1
		from jsonb_array_elements(public.pending_reminders()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000b'),
	'Bob has no push but is included, with no subscriptions, for the household''s saved listing'
);
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_reminders()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000c'
	),
	'members of another household without anything saved are left out'
);

-- A sent reminder is listed with the listing, and recorded only once.
reset role;
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours, sent_at)
select l.id, p.id, 'deadline', now() + interval '3 days', 24, now()
from public.listing l
join public.profile p on p.household_id = l.household_id
where p.id = '00000000-0000-0000-0000-00000000000a' and l.address = 'Larmgatan 3';
set role service_role;
select test.assert(
	(select jsonb_array_length(x -> 'sent') = 1
		from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'
			and x ->> 'address' = 'Larmgatan 3'),
	'sent reminders come with the listing'
);
select test.assert_raises(
	$$insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
		select listing_id, user_id, kind, target_at, lead_hours from public.reminder$$,
	'duplicate key',
	'a reminder is recorded at most once'
);
reset role;

-- Once applied, a listing needs no reminder, unless the source removes it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status)
select id, 'applied' from public.listing where address = 'Larmgatan 3';
select test.assert((select count(*) from public.reminder) = 0, 'Bob does not see Alice''s reminders');
reset role;

set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Larmgatan 3'
	),
	'an applied listing is not considered'
);
reset role;
update public.listing set removed_at = now()
	where address = 'Larmgatan 3'
		and household_id = (select household_id from public.profile
			where id = '00000000-0000-0000-0000-00000000000a');
set role service_role;
select test.assert(
	exists (
		select 1 from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Larmgatan 3' and x ->> 'removed_at' is not null
	),
	'an applied listing the source removed is considered'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert((select count(*) from public.reminder) = 1, 'Alice sees her reminder');
insert into public.listing_hidden (listing_id)
select id from public.listing where address = 'Larmgatan 3';
reset role;

set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Larmgatan 3'
	),
	'a listing marked "not interested" is not considered'
);
reset role;
