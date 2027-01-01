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

-- Once applied, a listing comes for the follow-up, with the latest letter and its sources.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status)
select id, 'applied' from public.listing where address = 'Larmgatan 3';
select test.assert((select count(*) from public.reminder) = 0, 'Bob does not see Alice''s reminders');
reset role;

set role service_role;
select test.assert(
	(select bool_and(x ->> 'status' = 'applied' and x -> 'letter_at' = 'null'::jsonb
			and x -> 'kept_waiting_at' = 'null'::jsonb and jsonb_typeof(x -> 'sources') = 'array'
			and (r -> 'preferences' ->> 'reminder_follow_up_days')::int = 7)
		from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Larmgatan 3'),
	'an applied listing is considered'
);
reset role;

-- A letter saved as sent is counted from; another note is not. Keeping waiting is the household's.
set role authenticated;
insert into public.listing_note (listing_id, body)
select id, b from public.listing, unnest(array[E'Skickat meddelande:\n\nHej!', 'Ring på måndag']) b
	where address = 'Larmgatan 3';
select public.keep_waiting(id) from public.listing where address = 'Larmgatan 3';
reset role;
-- An undo puts back what was there, and nothing after now is kept.
set role authenticated;
select test.assert(
	(select kept_waiting_by from public.listing where address = 'Larmgatan 3') = auth.uid(),
	'the household sees who chose to wait');
select public.keep_waiting(id, null) from public.listing where address = 'Larmgatan 3';
select test.assert(
	(select count(*) from public.listing where address = 'Larmgatan 3' and kept_waiting_at is null
		and kept_waiting_by is null) = 1,
	'an undo takes the waiting back');
select public.keep_waiting(id, now() + interval '9 days') from public.listing
	where address = 'Larmgatan 3';
select test.assert(
	(select count(*) from public.listing where address = 'Larmgatan 3' and kept_waiting_at <= now()) = 1,
	'a time to come counts as now');
reset role;
-- The other note is the later one.
update public.listing_note set created_at = now() + interval '1 minute' where body = 'Ring på måndag';
create table test.larm as
	select listing_id, created_at from public.listing_note where body like 'Skickat meddelande:%Hej!';
grant select on test.larm to authenticated, service_role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
select test.assert_raises(
	format('select public.keep_waiting(%L)', (select listing_id from test.larm)),
	'listing_not_found',
	'another household cannot answer for them'
);
select test.assert_raises(
	'update public.user_preferences set reminder_follow_up_days = 31',
	'reminder_follow_up_days_check',
	'more than 30 days is refused'
);
reset role;
set role service_role;
select test.assert(
	(select bool_and((x ->> 'letter_at')::timestamptz = (select created_at from test.larm)
			and x ->> 'kept_waiting_at' is not null)
		from jsonb_array_elements(public.pending_reminders()) r,
			jsonb_array_elements(r -> 'listings') x
		where x ->> 'address' = 'Larmgatan 3'),
	'the latest letter and that they keep waiting are given'
);
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
select listing_id, '00000000-0000-0000-0000-00000000000b', 'follow_up', now(), 168 from test.larm;
insert into public.notification (user_id, kind, listing_id, title, body, url)
select '00000000-0000-0000-0000-00000000000b', 'follow_up', listing_id, 'Fråga', 'Larmgatan 3', '/listings/x'
from test.larm;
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
