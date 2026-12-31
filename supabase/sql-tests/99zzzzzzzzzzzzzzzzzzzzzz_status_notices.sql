-- Tests for telling the other member about status changes (spec 7.4).
-- Vera and Ture share a household, Olga has another. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000000d1', 'vera@example.com'),
	('00000000-0000-0000-0000-0000000000d2', 'ture@example.com'),
	('00000000-0000-0000-0000-0000000000d3', 'olga@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000dd01', 'Notishemmet'),
	('00000000-0000-0000-0000-00000000dd02', 'Grannhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000dd01', display_name = 'Vera'
	where id = '00000000-0000-0000-0000-0000000000d1';
update public.profile set household_id = '00000000-0000-0000-0000-00000000dd01', display_name = 'Ture'
	where id = '00000000-0000-0000-0000-0000000000d2';
update public.profile set household_id = '00000000-0000-0000-0000-00000000dd02'
	where id = '00000000-0000-0000-0000-0000000000d3';
insert into public.listing (id, household_id, address, rent_sek, rooms) values
	('00000000-0000-0000-0000-00000000dda1', '00000000-0000-0000-0000-00000000dd01', 'Notisgatan 1', 9000, 3);

-- The function's answer for one member, a minute later.
create function test.status_changes(p_user uuid)
returns jsonb
language sql
as $$
	update public.status_notice set created_at = created_at - interval '1 minute';
	select coalesce((
		select r -> 'changes' from jsonb_array_elements(public.pending_status_notices()) r
		where r ->> 'user_id' = p_user::text
	), '[]'::jsonb);
$$;

delete from public.status_notice;

-- Vera saves the listing: only Ture is to be told, and not at once.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'saved');
select test.assert_raises('select * from public.status_notice', 'permission denied', 'members cannot read the queue');
select test.assert_raises('select public.pending_status_notices()', 'permission denied', 'members cannot read what is to be sent');
reset role;
select test.assert(
	(select array_agg(user_id) = '{00000000-0000-0000-0000-0000000000d2}' from public.status_notice),
	'only the other member of the household is queued'
);
set role service_role;
select test.assert(
	public.pending_status_notices() = '[]'::jsonb,
	'a change waits while it can still be undone'
);
reset role;
select test.assert(
	(select jsonb_array_length(c) = 1
			and c -> 0 ->> 'changed_by_name' = 'Vera'
			and c -> 0 ->> 'status' = 'saved'
			and c -> 0 -> 'before' ->> 'status' = 'new'
			and c -> 0 -> 'listing' ->> 'address' = 'Notisgatan 1'
		from test.status_changes('00000000-0000-0000-0000-0000000000d2') c),
	'then it is sent, with who, what and which home'
);
select test.assert(
	jsonb_array_length(public.pending_status_notices('00000000-0000-0000-0000-00000000dda1')) = 1
		and public.pending_status_notices(gen_random_uuid()) = '[]'::jsonb,
	'it can be limited to one listing'
);

-- A viewing on top is one change, from what Ture last knew.
set role authenticated;
insert into public.listing_status (listing_id, status, viewing_at)
	values ('00000000-0000-0000-0000-00000000dda1', 'viewing_booked', '2027-01-10 14:00+01');
reset role;
select test.assert(
	public.pending_status_notices() = '[]'::jsonb,
	'a newer change makes the listing wait again'
);
select test.assert(
	(select jsonb_array_length(c) = 1
			and jsonb_array_length(c -> 0 -> 'notices') = 2
			and c -> 0 ->> 'status' = 'viewing_booked'
			and (c -> 0 ->> 'viewing_at')::timestamptz = '2027-01-10 14:00+01'
			and c -> 0 -> 'before' ->> 'status' = 'new'
		from test.status_changes('00000000-0000-0000-0000-0000000000d2') c),
	'two changes before anything is sent are told as one'
);

-- Told: the next change starts from there.
delete from public.status_notice;
set role authenticated;
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'offered');
reset role;
select test.assert(
	(select c -> 0 -> 'before' ->> 'status' = 'viewing_booked'
		from test.status_changes('00000000-0000-0000-0000-0000000000d2') c),
	'before is the status the member was last told'
);

-- Hidden homes are left out; one shown again is not.
insert into public.listing_hidden (listing_id, household_id)
	values ('00000000-0000-0000-0000-00000000dda1', '00000000-0000-0000-0000-00000000dd01');
select test.assert(public.pending_status_notices() = '[]'::jsonb, 'a hidden listing is left out');
delete from public.listing_hidden where listing_id = '00000000-0000-0000-0000-00000000dda1';

-- An undone change is never told.
set role authenticated;
select public.undo_listing_status(id) from public.listing_status where status = 'offered'
	and listing_id = '00000000-0000-0000-0000-00000000dda1';
reset role;
select test.assert(not exists (select 1 from public.status_notice), 'undoing a change takes its notice back');

-- Ture answers a change with one of his own: he has seen it, and Vera is told.
set role authenticated;
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'offered');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2"}', false);
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'signed');
reset role;
select test.assert(
	(select array_agg(user_id) = '{00000000-0000-0000-0000-0000000000d1}' from public.status_notice),
	'a member who changes the status is not told about the older change'
);

-- A viewing without its time waits a few minutes for it.
delete from public.status_notice;
set role authenticated;
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'viewing_booked');
reset role;
select test.assert(
	test.status_changes('00000000-0000-0000-0000-0000000000d1') = '[]'::jsonb,
	'a viewing without a time is not told after a minute'
);
update public.status_notice set created_at = now() - interval '4 minutes';
select test.assert(
	(select r -> 'preferences' ->> 'notify_status_changes' = 'all'
			and r -> 'changes' -> 0 ->> 'status' = 'viewing_booked'
			and r -> 'changes' -> 0 -> 'viewing_at' = 'null'::jsonb
		from jsonb_array_elements(public.pending_status_notices()) r),
	'after that it is, with what the member wants to be told'
);

-- Three days on it is no longer news.
update public.status_notice set created_at = now() - interval '4 days';
select test.assert(public.pending_status_notices() = '[]'::jsonb, 'an old change is not sent');
delete from public.status_notice;

-- Turned off: nothing is queued.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1"}', false);
update public.user_preferences set notify_status_changes = 'off';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2"}', false);
insert into public.listing_status (listing_id, status) values ('00000000-0000-0000-0000-00000000dda1', 'declined');
reset role;
select test.assert(not exists (select 1 from public.status_notice), 'a member who turned it off is not queued');

-- The list and the run's log take the new names.
insert into public.notification (user_id, kind, listing_id, title, body, url) values
	('00000000-0000-0000-0000-0000000000d1', 'status_change', '00000000-0000-0000-0000-00000000dda1', 'x', '', '/');
insert into public.job_run (run_id, stage, started_at, finished_at, counts)
	values (gen_random_uuid(), 'status_notices', now(), now(), '{}');
select test.assert(true, 'status_change and status_notices are allowed');

drop function test.status_changes(uuid);
