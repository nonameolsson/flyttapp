-- Tests for housing queues and their renewal reminders (spec 7.14). Kim and
-- Lo share a household, Max has another. Uses its own made-up people and
-- queues so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

-- Today in the members' time zone (the default, Europe/Stockholm).
\set today '((now() at time zone ''Europe/Stockholm'')::date)'

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000401', 'kim@example.com'),
	('00000000-0000-0000-0000-000000000402', 'lo@example.com'),
	('00000000-0000-0000-0000-000000000403', 'max@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000403"}', false);
set role authenticated;
select public.create_household('Max hushåll');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
select public.create_household('Kims hushåll');
select public.invite_household_member('lo@example.com');
reset role;

set role anon;
select test.assert_raises(
	'select * from public.housing_queue', 'permission denied', 'anon cannot read queues'
);
reset role;

-- Kim adds queues for herself and for Lo.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
set role authenticated;

-- Due in about 20 days (a short month can move it a few days earlier).
insert into public.housing_queue (user_id, landlord_id, joined_on, renew_every_months)
values (auth.uid(), 'simrishamns_bostader', :today + 20 - interval '12 months', 12);
-- About 10 days overdue.
insert into public.housing_queue (user_id, name, joined_on, renew_every_months)
values (auth.uid(), 'Påhittade kön', :today - 10 - interval '12 months', 12);
-- Overdue for over a month: shown as overdue on the page, no reminder.
insert into public.housing_queue (user_id, name, joined_on, last_renewed_on, renew_every_months)
values (auth.uid(), 'Gamla kön', :today - interval '3 years', :today - 40 - interval '6 months', 6);
-- Never needs renewing.
insert into public.housing_queue (user_id, name, joined_on)
values (auth.uid(), 'Evighetskön', :today - interval '2 years');
-- Lo's queue, a few days overdue, added by Kim.
insert into public.housing_queue (user_id, name, url, joined_on, renew_every_months, note)
values ('00000000-0000-0000-0000-000000000402', 'Exempelkön', 'https://example.com/login',
	:today - 3 - interval '24 months', 24, 'Logga in med e-post');

select test.assert(
	(select count(*) = 5 and bool_and(household_id = private.current_household_id())
		from public.housing_queue),
	'queues belong to the member''s household'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, joined_on)
		values ('00000000-0000-0000-0000-000000000403', 'x', current_date)$$,
	'queue_member_not_in_household',
	'a queue for a member of another household is refused'
);
select test.assert_raises(
	$$update public.housing_queue set user_id = '00000000-0000-0000-0000-000000000403'
		where name = 'Exempelkön'$$,
	'queue_member_not_in_household',
	'a queue cannot be moved to a member of another household'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, joined_on) values (auth.uid(), current_date)$$,
	'housing_queue_named',
	'a queue needs a landlord or a name'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, joined_on) values (auth.uid(), '  ', current_date)$$,
	'housing_queue_name_check',
	'a blank name is refused'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, url, joined_on)
		values (auth.uid(), 'x', 'http://example.com', current_date)$$,
	'housing_queue_url_check',
	'a login page must be https'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, joined_on, note)
		values (auth.uid(), 'x', current_date, 'Mitt nummer 19900101-1234')$$,
	'housing_queue_note_check',
	'a personnummer in the note is refused'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, joined_on, renew_every_months)
		values (auth.uid(), 'x', current_date, 0)$$,
	'housing_queue_renew_every_months_check',
	'the renewal interval is 1 to 36 months'
);
select test.assert_raises(
	$$insert into public.housing_queue (user_id, name, joined_on, last_renewed_on)
		values (auth.uid(), 'x', current_date, current_date - 1)$$,
	'housing_queue_renewed_after_joining',
	'a renewal before joining is refused'
);
select test.assert_raises(
	$$insert into public.housing_queue (household_id, user_id, name, joined_on)
		values ((select household_id from public.profile where id = '00000000-0000-0000-0000-000000000403'),
			auth.uid(), 'x', current_date)$$,
	'permission denied',
	'a member cannot choose the household'
);
select test.assert_raises(
	'select public.pending_queue_reminders()',
	'permission denied',
	'members cannot read pending queue reminders'
);
select test.assert_raises(
	$$insert into public.queue_reminder (queue_id, user_id, due_on, lead_days)
		select id, auth.uid(), current_date, 0 from public.housing_queue limit 1$$,
	'permission denied',
	'members cannot write queue reminders'
);

-- Lo sees the household's queues; Max sees none and changes none.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000402"}', false);
select test.assert((select count(*) from public.housing_queue) = 5, 'Lo sees the household''s queues');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000403"}', false);
select test.assert((select count(*) from public.housing_queue) = 0, 'Max sees no other household''s queues');
update public.housing_queue set note = 'hej';
delete from public.housing_queue;
reset role;
select test.assert(
	(select count(*) = 5 and bool_and(note is distinct from 'hej') from public.housing_queue
		where household_id = (select household_id from public.profile
			where id = '00000000-0000-0000-0000-000000000401')),
	'Max cannot change or remove another household''s queues'
);

-- Which reminders are due.
create temporary table due as
	select (r ->> 'user_id')::uuid as user_id, q ->> 'name' as name, q ->> 'url' as url,
		(q ->> 'due_on')::date as due_on, q -> 'lead_days' as lead_days
	from jsonb_array_elements(public.pending_queue_reminders()) r,
		jsonb_array_elements(r -> 'queues') q
	where r ->> 'user_id' in (
		'00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000402'
	);
grant select on due to service_role;

select test.assert(
	(select count(*) from due) = 3,
	'three queues are due: soon, overdue and a few days overdue'
);
select test.assert(
	(select lead_days = '[30]' and name = 'Simrishamns Bostäder' and url like 'https://%'
		from due where user_id = '00000000-0000-0000-0000-000000000401'
			and due_on > :today),
	'a queue due within 30 days has its 30-day reminder, with the catalog name and website'
);
select test.assert(
	(select lead_days = '[30, 7, 0, -7]' from due where name = 'Påhittade kön'),
	'a queue overdue for a week has every reminder up to the overdue one'
);
select test.assert(
	(select lead_days = '[30, 7, 0]' and user_id = '00000000-0000-0000-0000-000000000402'
			and url = 'https://example.com/login'
		from due where name = 'Exempelkön'),
	'Lo''s queue reminds Lo only, with its own login page'
);
select test.assert(
	not exists (select 1 from due where name in ('Gamla kön', 'Evighetskön')),
	'old overdue queues and queues without renewal are left out'
);

-- The server records what it sends; nothing is sent twice.
set role service_role;
insert into public.queue_reminder (queue_id, user_id, due_on, lead_days, sent_at)
select q.id, q.user_id, d.due_on, lead::smallint, now()
from public.housing_queue q
join due d on d.name = coalesce((select l.name from public.landlord l where l.id = q.landlord_id), q.name)
cross join lateral jsonb_array_elements_text(d.lead_days) lead
where q.name is distinct from 'Exempelkön';
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_queue_reminders()) r,
			jsonb_array_elements(r -> 'queues') q
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000401'
	),
	'sent reminders are not due again'
);
select test.assert(
	(select count(*) = 1 from jsonb_array_elements(public.pending_queue_reminders()) r,
			jsonb_array_elements(r -> 'queues') q
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000402'),
	'unsent reminders stay due'
);
insert into public.notification (user_id, kind, title, body, url)
values ('00000000-0000-0000-0000-000000000401', 'queue', 'Förnya din köplats', 'Text', '/search/queues');
reset role;

-- Lo renews her queue: the date moves two years on.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000402"}', false);
set role authenticated;
update public.housing_queue set last_renewed_on = :today where name = 'Exempelkön';
reset role;
select test.assert(
	(select private.queue_due_on(joined_on, last_renewed_on, renew_every_months)
		= (:today + interval '24 months')::date from public.housing_queue where name = 'Exempelkön'),
	'renewing moves the renewal date'
);
set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_queue_reminders()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000402'
	),
	'nothing is due after renewing'
);
reset role;

-- A month that is too short ends on its last day, as in src/lib/queues.ts.
select test.assert(
	private.queue_due_on('2025-01-31', null, 1::smallint) = '2025-02-28'
		and private.queue_due_on('2024-01-31', null, 1::smallint) = '2024-02-29'
		and private.queue_due_on('2024-01-31', '2024-03-15', 12::smallint) = '2025-03-15',
	'renewal dates across month ends'
);

-- Members only read their own reminder log.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000402"}', false);
set role authenticated;
select test.assert((select count(*) from public.queue_reminder) = 0, 'Lo sees no reminders of Kim''s');

-- The export holds the household's queues and the user's own reminders.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
select test.assert((select count(*) from public.queue_reminder) = 5, 'Kim sees her reminders');
select public.export_my_data()::jsonb as kim \gset
select test.assert(
	jsonb_array_length((:'kim'::jsonb) -> 'housing_queue') = 5
		and (select count(*) from jsonb_array_elements((:'kim'::jsonb) -> 'housing_queue') q
			where q ->> 'user_id' = 'other member') = 1
		and (select count(*) from jsonb_array_elements((:'kim'::jsonb) -> 'housing_queue') q
			where q ->> 'user_id' = 'you') = 4
		and not ((:'kim'::jsonb) -> 'housing_queue' -> 0 ? 'household_id'),
	'the export holds the household''s queues, the other member''s as "other member"'
);
select test.assert(
	jsonb_array_length((:'kim'::jsonb) -> 'queue_reminder') = 5,
	'the export holds the user''s own queue reminders'
);

-- Lo leaves the household and takes her queue along.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000402"}', false);
select test.assert(public.leave_household() = 'left', 'Lo leaves the household');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
select test.assert(
	(select count(*) from public.housing_queue) = 4
		and not exists (select 1 from public.housing_queue where name = 'Exempelkön'),
	'a member who leaves takes their queues along'
);
reset role;
