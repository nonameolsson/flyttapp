-- Tests for the daily digest of new listings (spec 7.4, issue #54). Dora and
-- Eli share a household; all places and people are made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000d61', 'dora.digest@example.com'),
	('00000000-0000-0000-0000-000000000d62', 'eli.digest@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d61"}', false);
set role authenticated;
select public.create_household('Doras hushåll');
select public.invite_household_member('eli.digest@example.com');
insert into public.search_area (name, center_lat, center_lng) values ('Digestby', 55.6, 14.3);

select test.assert_raises(
	'select public.pending_digests()',
	'permission denied',
	'members cannot read pending digests'
);
select test.assert(
	(select digest_mode = 'off' and digest_time = '08:00' from public.user_preferences),
	'the digest is off by default, at 08:00'
);
reset role;

create temp table dora as
select household_id as id from public.profile where id = '00000000-0000-0000-0000-000000000d61';
grant select on dora to service_role;

set role service_role;
select public.ingest_listings('boio', '[
	{"external_id": "digest-1", "url": "https://example.com/digest-1", "address": "Sammangatan 1",
	 "area": "Digestby", "type": "apartment", "rooms": 3, "rent_sek": 8000},
	{"external_id": "digest-2", "url": "https://example.com/digest-2", "address": "Sammangatan 2",
	 "area": "Digestby", "type": "apartment", "rooms": 2, "rent_sek": 9000}
]'::jsonb, (select id from dora));

create temp table dora_digest as
select r from jsonb_array_elements(public.pending_digests()) r
where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61';
select test.assert(
	not exists (select 1 from dora_digest),
	'a member with the digest off has none due'
);
select test.assert(
	exists (
		select 1 from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61'
	),
	'a member with the digest off is alerted as before'
);
reset role;

-- Dora turns the digest on, at midnight: today's digest time has passed.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d61"}', false);
set role authenticated;
update public.user_preferences set digest_mode = 'with_alerts', digest_time = '00:00';
reset role;

set role service_role;
truncate dora_digest;
insert into dora_digest
select r from jsonb_array_elements(public.pending_digests()) r
where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61';
select test.assert(
	(select count(*) = 1 from dora_digest),
	'the digest is due once its time has passed'
);
select test.assert(
	(select jsonb_array_length(r -> 'listings') = 2 from dora_digest),
	'it holds the household''s new listings'
);
select test.assert(
	(select (r ->> 'slot_at')::timestamptz
		= ((now() at time zone 'Europe/Stockholm')::date + time '00:00') at time zone 'Europe/Stockholm'
		from dora_digest),
	'its slot is today''s digest time in the member''s time zone'
);
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_digests()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d62'
	),
	'the other member''s digest is their own choice'
);

-- The run records it; it is not due again until the next digest time.
insert into public.digest (user_id, slot_at, listings, sent_at)
select '00000000-0000-0000-0000-000000000d61', (r ->> 'slot_at')::timestamptz, 2, now()
from dora_digest;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_digests()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61'
	),
	'a recorded digest is not due again'
);
select test.assert_raises(
	$$insert into public.digest (user_id, slot_at)
		select '00000000-0000-0000-0000-000000000d61', (r ->> 'slot_at')::timestamptz from dora_digest$$,
	'digest_user_id_slot_at_key',
	'one digest per member and digest time'
);
insert into public.digest (user_id, slot_at) values
	('00000000-0000-0000-0000-000000000d62', now() - interval '1 day');
insert into public.notification (user_id, kind, title, body, url)
values ('00000000-0000-0000-0000-000000000d61', 'digest', '2 nya bostäder', 'Test', '/');
reset role;

-- The next digest counts only listings first seen after the last one.
update public.digest set created_at = now() - interval '1 day', slot_at = now() - interval '1 day'
where user_id = '00000000-0000-0000-0000-000000000d61';
update public.listing set first_seen_at = now() - interval '25 hours'
where household_id = (select id from dora) and address = 'Sammangatan 1';
set role service_role;
select test.assert(
	(select jsonb_array_length(r -> 'listings') = 1
		from jsonb_array_elements(public.pending_digests()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61'),
	'listings an earlier digest covered are not counted again'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d61"}', false);
set role authenticated;
select test.assert(
	(select count(*) = 1 from public.digest),
	'a member reads only their own digests'
);
select test.assert(
	jsonb_array_length(public.export_my_data() -> 'digest') = 1,
	'the data download holds the member''s digests'
);
select test.assert_raises(
	$$insert into public.digest (user_id, slot_at) values (auth.uid(), now())$$,
	'permission denied',
	'members cannot record digests'
);

-- Digest only: no alerts one by one.
update public.user_preferences set digest_mode = 'only';
reset role;
set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61'
	),
	'a member on digest only gets no alerts one by one'
);
reset role;

-- Back to alerts: the listings the digest covered do not arrive one by one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000d61"}', false);
set role authenticated;
update public.user_preferences set instant_alerts_from = now() - interval '10 years';
select test.assert(
	(select instant_alerts_from is null from public.user_preferences),
	'members cannot set when alerts start'
);
update public.user_preferences set digest_mode = 'with_alerts';
select test.assert(
	(select instant_alerts_from is not null from public.user_preferences),
	'leaving digest only stamps when alerts start again'
);
reset role;
set role service_role;
select test.assert(
	not exists (
		select 1 from jsonb_array_elements(public.pending_alerts()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-000000000d61'
	),
	'listings from before leaving digest only do not alert'
);
reset role;
