-- Tests for the overview's usage numbers (admin_usage()) and the API call
-- counts (record_api_usage()). Other tests' rows are in the same database,
-- so the household numbers are compared with a snapshot. Made-up people.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000c01', 'usage-admin@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c01"}', false);
set role authenticated;
select public.create_household('Användningstest');
reset role;
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000c01');

create temp table usage_before as select public.admin_usage() as u;

-- A new member who signed in today, with push on two devices.
insert into auth.users (id, email, last_sign_in_at) values
	('00000000-0000-0000-0000-000000000c02', 'usage-member@example.com', now());
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c02"}', false);
set role authenticated;
select public.create_household('Aktivt hushåll');
reset role;
insert into public.push_subscription (user_id, endpoint, p256dh, auth) values
	('00000000-0000-0000-0000-000000000c02', 'https://push.example.com/usage-1', 'key', 'secret'),
	('00000000-0000-0000-0000-000000000c02', 'https://push.example.com/usage-2', 'key', 'secret');

-- An account made two weeks ago, without a household.
insert into auth.users (id, email, created_at) values
	('00000000-0000-0000-0000-000000000c03', 'usage-old@example.com', now() - interval '14 days');

-- The admin's household was last used 20 days ago.
update auth.users set last_sign_in_at = now() - interval '20 days'
	where id = '00000000-0000-0000-0000-000000000c01';

-- Counted calls.
set role service_role;
select public.record_api_usage('ors_matrix', 3);
select public.record_api_usage('ors_matrix', 2);
select public.record_api_usage('ors_geocode');
reset role;

select test.assert_raises(
	$$select public.record_api_usage('somewhere_else', 1)$$, 'check constraint',
	'only known services are counted'
);

set role authenticated;
select test.assert_raises(
	$$select public.record_api_usage('ors_matrix', 1)$$, 'permission denied',
	'members cannot add to the counts'
);
select test.assert_raises(
	'select * from public.api_usage', 'permission denied', 'members cannot read the counts'
);
-- Still signed in as the member.
select test.assert_raises(
	'select public.admin_usage()', 'not_admin', 'members cannot read the usage numbers'
);
reset role;

set role anon;
select test.assert_raises(
	'select public.admin_usage()', 'permission denied', 'anon cannot read the usage numbers'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000c01"}', false);
set role authenticated;
create temp table usage_after as select public.admin_usage() as u;
reset role;

create temp table usage_delta as
select
	(a.u ->> 'households')::int - (b.u ->> 'households')::int as households,
	(a.u ->> 'members')::int - (b.u ->> 'members')::int as members,
	(a.u ->> 'active_7d')::int - (b.u ->> 'active_7d')::int as active_7d,
	(a.u ->> 'active_30d')::int - (b.u ->> 'active_30d')::int as active_30d,
	(a.u ->> 'push_members')::int - (b.u ->> 'push_members')::int as push_members,
	(a.u ->> 'push_subscriptions')::int - (b.u ->> 'push_subscriptions')::int as push_subscriptions,
	(a.u -> 'signups' -> 7 ->> 'count')::int - (b.u -> 'signups' -> 7 ->> 'count')::int as signups_now,
	(a.u -> 'signups' -> 5 ->> 'count')::int - (b.u -> 'signups' -> 5 ->> 'count')::int as signups_2w
from usage_after a, usage_before b;

select test.assert(
	jsonb_array_length((select u -> 'signups' from usage_after)) = 8,
	'eight weeks of sign-ups, empty weeks included'
);
select test.assert(
	(select row(households, members, push_members, push_subscriptions)::text from usage_delta)
	= row(1, 1, 1, 2)::text,
	'a new household, its member and their two devices are counted'
);
select test.assert(
	(select row(active_7d, active_30d)::text from usage_delta) = row(1, 2)::text,
	'activity today counts for 7 and 30 days, 20 days ago only for 30'
);
select test.assert(
	(select row(signups_now, signups_2w)::text from usage_delta) = row(1, 1)::text,
	'sign-ups land in the week they were made'
);
select test.assert(
	(select u -> 'api' from usage_after) @> jsonb_build_array(
		jsonb_build_object('service', 'ors_matrix', 'calls', 5),
		jsonb_build_object('service', 'ors_geocode', 'calls', 1)
	),
	'calls add up per service and day'
);

drop table usage_before, usage_after, usage_delta;
