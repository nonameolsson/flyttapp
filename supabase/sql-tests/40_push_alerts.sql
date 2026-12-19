-- Tests for push subscriptions, pending alerts and the alert log (spec 7.4).
-- Runs after 30_status_and_notes.sql. Alice and Bob share a household, Carol
-- has her own. All people, addresses and endpoints here are made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Anonymous visitors see nothing and cannot subscribe.
set role anon;
select test.assert_raises('select id from public.push_subscription', 'permission denied', 'anon cannot read subscriptions');
select test.assert_raises('select id from public.alert', 'permission denied', 'anon cannot read alerts');
select test.assert_raises(
	$$select public.save_push_subscription('https://push.example.com/x', 'k', 's')$$,
	'permission denied',
	'anon cannot subscribe'
);
reset role;

-- Bob turns notifications on in a browser, then Alice signs in on the same
-- browser and turns them on: the subscription moves to her.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select public.save_push_subscription('https://push.example.com/shared', 'bob-key', 'bob-auth');
select test.assert(
	(select count(*) from public.push_subscription) = 1,
	'Bob sees his subscription'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.save_push_subscription('https://push.example.com/shared', 'alice-key', 'alice-auth');
select public.save_push_subscription('https://push.example.com/alice-phone', 'k2', 's2');
select test.assert(
	(select count(*) from public.push_subscription) = 2,
	'Alice sees her two subscriptions'
);
select test.assert_raises(
	'select p256dh from public.push_subscription',
	'permission denied',
	'the encryption keys are not readable by members'
);
select test.assert_raises(
	$$insert into public.push_subscription (user_id, endpoint, p256dh, auth)
		values (auth.uid(), 'https://push.example.com/y', 'k', 's')$$,
	'permission denied',
	'subscriptions are only added through save_push_subscription'
);
select test.assert_raises(
	$$select public.save_push_subscription('http://push.example.com/insecure', 'k', 's')$$,
	'check constraint',
	'only https endpoints are accepted'
);
select test.assert_raises('select public.pending_alerts()', 'permission denied', 'members cannot read pending alerts');
select test.assert_raises(
	$$insert into public.alert (listing_id, user_id, score)
		select id, auth.uid(), 99 from public.listing limit 1$$,
	'permission denied',
	'members cannot write alerts'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.push_subscription) = 0,
	'Bob no longer has the moved subscription'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
delete from public.push_subscription;
select test.assert(
	(select count(*) from public.push_subscription) = 0,
	'Carol sees no one else''s subscriptions'
);
reset role;
select test.assert(
	(select count(*) from public.push_subscription) = 2,
	'Carol cannot remove someone else''s subscriptions'
);

-- Two new listings arrive after Alice turned notifications on; one of them
-- is then marked "not interested".
set role service_role;
select public.ingest_listings('simrishamns_bostader', '[
	{"external_id": "s1", "url": "https://example.com/s1", "address": "Larmgatan 3",
	 "area": "Simrishamn", "type": "apartment", "rooms": 3, "rent_sek": 9000},
	{"external_id": "s2", "url": "https://example.com/s2", "address": "Larmgatan 5",
	 "area": "Simrishamn", "type": "apartment", "rooms": 2, "rent_sek": 8000}
]'::jsonb);
reset role;
insert into public.listing_hidden (listing_id, household_id)
select l.id, l.household_id from public.listing l
join public.profile p on p.household_id = l.household_id
where p.id = '00000000-0000-0000-0000-00000000000a' and l.address = 'Larmgatan 5';

set role service_role;
select test.assert(
	jsonb_array_length(public.pending_alerts()) = 3,
	'every member with something new is included, with or without push'
);
select test.assert(
	(select r -> 'subscriptions' = '[]'::jsonb
		and jsonb_array_length(r -> 'listings') = 1
		from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000b'),
	'Bob has no push, so he comes with no subscriptions and the listing'
);
select test.assert(
	(select r -> 'subscriptions' = '[]'::jsonb
		and jsonb_array_length(r -> 'listings') = 2
		from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000c'),
	'Carol in another household has no push either and gets her own household''s listings'
);
select test.assert(
	(select r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'
		and jsonb_array_length(r -> 'subscriptions') = 2
		and (r -> 'preferences' ->> 'alert_threshold')::int = 80
		and r ->> 'language' = 'en'
		from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'),
	'Alice is included with her subscriptions and preferences'
);
select test.assert(
	(select array_agg(x ->> 'address')
		from jsonb_array_elements(public.pending_alerts()) r,
			jsonb_array_elements(r -> 'listings') x
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a') = array['Larmgatan 3'],
	'only listings new since she subscribed, and not hidden, are considered'
);

-- Once the alert is recorded, the listing is not considered again.
reset role;
create temp table alerted as
select l.id from public.listing l
join public.profile p on p.household_id = l.household_id
where p.id = '00000000-0000-0000-0000-00000000000a' and l.address = 'Larmgatan 3';
grant select on alerted to service_role;
set role service_role;
insert into public.alert (listing_id, user_id, score)
select id, '00000000-0000-0000-0000-00000000000a', 82 from alerted;
update public.alert set sent_at = now();
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000000a'
	),
	'an alerted listing is not alerted again'
);
select test.assert_raises(
	$$insert into public.alert (listing_id, user_id, score)
		select listing_id, user_id, 90 from public.alert$$,
	'duplicate key',
	'a listing is alerted to a member at most once'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert((select count(*) from public.alert) = 1, 'Alice sees her alert');
delete from public.push_subscription where endpoint = 'https://push.example.com/alice-phone';
select test.assert(
	(select count(*) from public.push_subscription) = 1,
	'Alice can turn notifications off on a device'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert((select count(*) from public.alert) = 0, 'Bob does not see Alice''s alerts');
reset role;
