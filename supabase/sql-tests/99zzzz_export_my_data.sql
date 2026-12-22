-- Tests for the data export (spec 7.1, 10; GDPR art. 15 and 20):
-- public.export_my_data(). Mira and Nils share a household, Olof has another,
-- Pia has none. Uses its own made-up people so earlier files stay as they are.
-- The tokens, endpoints and keys below are made up and must never show up in
-- an export.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000301', 'mira@example.com'),
	('00000000-0000-0000-0000-000000000302', 'nils@example.com'),
	('00000000-0000-0000-0000-000000000303', 'olof@example.com'),
	('00000000-0000-0000-0000-000000000304', 'pia@example.com');

-- Mira starts a household and Nils joins; Olof has his own.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000301"}', false);
set role authenticated;
select public.create_household('Miras hushåll');
select public.invite_household_member('nils@example.com');
insert into public.search_area (name, center_lat, center_lng) values ('Exportköping', 55.6, 14.1);
insert into public.listing (address, area, type, rooms, rent_sek, created_by)
values ('Exportgatan 1', 'Simrishamn', 'apartment', 2, 8500, auth.uid());
insert into public.listing_note (listing_id, body)
select id, 'Mira gillar köket' from public.listing where address = 'Exportgatan 1';
insert into public.listing_status (listing_id, status)
select id, 'saved' from public.listing where address = 'Exportgatan 1';
insert into public.message_template (name, body_sv, body_en)
values ('Exportmall', 'Hej {address}', 'Hello {address}');
insert into public.finance_profile (user_id, employer, monthly_income)
values (auth.uid(), 'Miras Bolag AB', 41234);
insert into public.share_link (label, fields, rent_sek, language, expires_at)
values ('Exportlänken', '{names,income}', 9000, 'sv', now() + interval '7 days');
select public.suggest_landlord('Miras Bostäder', 'Simrishamn', 'https://example.com/mira');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000302"}', false);
insert into public.listing (address, area, type, rooms, rent_sek, created_by)
values ('Nilsvägen 2', 'Simrishamn', 'apartment', 3, 9500, auth.uid());
insert into public.listing_note (listing_id, body)
select id, 'Nils tycker det är dyrt' from public.listing where address = 'Nilsvägen 2';
insert into public.listing_status (listing_id, status)
select id, 'saved' from public.listing where address = 'Nilsvägen 2';
insert into public.listing_hidden (listing_id)
select id from public.listing where address = 'Nilsvägen 2';
insert into public.finance_profile (user_id, employer, monthly_income)
values (auth.uid(), 'Nils Konsult AB', 31337);
select public.suggest_landlord('Nils Fastigheter', 'Simrishamn', 'https://example.com/nils');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000303"}', false);
select public.create_household('Olofs hushåll');
select public.invite_household_member('gäst@example.com');
insert into public.search_area (name, center_lat, center_lng) values ('Olofstad', 56.0, 13.0);
insert into public.listing (address, area, type, rooms, rent_sek, created_by)
values ('Annanstans 9', 'Ystad', 'apartment', 1, 7000, auth.uid());
insert into public.listing_note (listing_id, body)
select id, 'Olofs hemliga anteckning' from public.listing where address = 'Annanstans 9';
insert into public.message_template (name, body_sv, body_en)
values ('Olofs mall', 'Hej från Olof', 'Hello from Olof');
insert into public.finance_profile (user_id, employer, monthly_income)
values (auth.uid(), 'Olofs Verkstad AB', 77777);
insert into public.share_link (label, fields, expires_at)
values ('Olofs länk', '{intro}', now() + interval '7 days');
reset role;

-- Server-side rows: sources with raw payloads, images, devices, alerts,
-- reminders and notifications.
insert into public.listing_source (listing_id, household_id, source, url, raw_payload)
select id, household_id, 'qasa', 'https://qasa.example.com/home/1', '{"marker": "RAWPAYLOADMARKER"}'
from public.listing where address = 'Exportgatan 1';
insert into public.listing_image (listing_id, household_id, url, position)
select id, household_id, 'https://images.example.com/exportgatan-1.jpg', 0
from public.listing where address = 'Exportgatan 1';
insert into public.listing_source (listing_id, household_id, source, url, raw_payload)
select id, household_id, 'qasa', 'https://qasa.example.com/home/9', '{"marker": "OLOFRAWMARKER"}'
from public.listing where address = 'Annanstans 9';

insert into public.push_subscription (user_id, endpoint, p256dh, auth) values
	('00000000-0000-0000-0000-000000000301',
		'https://push.example.com/send/mira-endpoint-secret', 'mira-p256dh-secret', 'mira-auth-secret'),
	('00000000-0000-0000-0000-000000000302',
		'https://push.example.com/send/nils-endpoint-secret', 'nils-p256dh-secret', 'nils-auth-secret'),
	('00000000-0000-0000-0000-000000000303',
		'https://push.example.com/send/olof-endpoint-secret', 'olof-p256dh-secret', 'olof-auth-secret');
insert into public.alert (listing_id, user_id, score)
select id, '00000000-0000-0000-0000-000000000301', 81 from public.listing where address = 'Exportgatan 1';
insert into public.alert (listing_id, user_id, score)
select id, '00000000-0000-0000-0000-000000000302', 82 from public.listing where address = 'Exportgatan 1';
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
select id, '00000000-0000-0000-0000-000000000301', 'saved', now(), 72
from public.listing where address = 'Exportgatan 1';
insert into public.reminder (listing_id, user_id, kind, target_at, lead_hours)
select id, '00000000-0000-0000-0000-000000000302', 'saved', now(), 72
from public.listing where address = 'Exportgatan 1';
insert into public.notification (user_id, kind, title, body, url) values
	('00000000-0000-0000-0000-000000000301', 'alert_summary', 'Mira får detta', '', '/'),
	('00000000-0000-0000-0000-000000000302', 'alert_summary', 'Nils får detta', '', '/');
insert into public.app_admin (user_id) values ('00000000-0000-0000-0000-000000000301');

-- Someone other than a member opens Mira's link, which logs a view.
select token as mira_token from public.share_link where label = 'Exportlänken' \gset
select token as olof_token from public.share_link where label = 'Olofs länk' \gset
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select public.shared_summary(:'mira_token');
reset role;

-- Not for anonymous visitors or requests without a user.
set role anon;
select test.assert_raises(
	'select public.export_my_data()', 'permission denied', 'anon cannot export'
);
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select test.assert_raises(
	'select public.export_my_data()', 'not_authenticated', 'a request without a user cannot export'
);
reset role;

-- Mira's export.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000301"}', false);
set role authenticated;
select public.export_my_data()::text as mira \gset
reset role;

select test.assert(
	(:'mira'::jsonb ->> 'format_version')::int = 1
		and (:'mira'::jsonb ->> 'exported_at')::timestamptz > now() - interval '1 minute',
	'the export says its version and when it was made'
);
select test.assert(
	:'mira'::jsonb -> 'profile' ->> 'email' = 'mira@example.com'
		and :'mira'::jsonb -> 'profile' ->> 'household_name' = 'Miras hushåll'
		and :'mira'::jsonb -> 'profile' ->> 'language' is not null
		and :'mira'::jsonb -> 'user_preferences' ->> 'alert_threshold' = '70'
		and not :'mira'::jsonb -> 'user_preferences' ? 'user_id',
	'the export holds the member''s profile and preferences'
);

-- Finances: own only.
select test.assert(
	:'mira'::jsonb -> 'finance_profile' ->> 'employer' = 'Miras Bolag AB'
		and (:'mira'::jsonb -> 'finance_profile' ->> 'monthly_income')::int = 41234
		and :'mira'::jsonb -> 'finance_profile' ->> 'updated_by' = 'you',
	'the export holds the member''s own finance profile'
);
-- Incomes are matched as whole values: the same digits can turn up in a random
-- id or a timestamp's microseconds.
select test.assert(
	:'mira' !~ '[ "]31337\M' and :'mira' not like '%Nils Konsult%'
		and :'mira' !~ '[ "]77777\M' and :'mira' not like '%Olofs Verkstad%',
	'the export has nobody else''s finances'
);

-- The household's shared data.
select test.assert(
	:'mira'::jsonb -> 'household' ->> 'name' = 'Miras hushåll'
		and :'mira'::jsonb -> 'household' ->> 'created_by' = 'you'
		and not :'mira'::jsonb -> 'household' ? 'areas_changed_at',
	'the export holds the household'
);
select test.assert(
	jsonb_array_length(:'mira'::jsonb -> 'search_area') = 1
		and :'mira'::jsonb -> 'search_area' -> 0 ->> 'name' = 'Exportköping'
		and jsonb_array_length(:'mira'::jsonb -> 'message_template') = 1
		and :'mira'::jsonb -> 'message_template' -> 0 ->> 'name' = 'Exportmall'
		and :'mira'::jsonb -> 'message_template' -> 0 ->> 'created_by' = 'you',
	'the export holds the household''s areas and templates'
);
select test.assert(
	(select count(*) = 2 and bool_or(l ->> 'address' = 'Exportgatan 1')
			and bool_or(l ->> 'address' = 'Nilsvägen 2')
		from jsonb_array_elements(:'mira'::jsonb -> 'listing') l),
	'the export holds the household''s listings'
);
select test.assert(
	(select l -> 'listing_source' -> 0 ->> 'url' = 'https://qasa.example.com/home/1'
			and not l -> 'listing_source' -> 0 ? 'raw_payload'
			and l -> 'listing_image' -> 0 ->> 'url' = 'https://images.example.com/exportgatan-1.jpg'
			and l -> 'listing_status' -> 0 ->> 'status' = 'saved'
			and l -> 'listing_status' -> 0 ->> 'changed_by' = 'you'
			and l -> 'listing_note' -> 0 ->> 'body' = 'Mira gillar köket'
			and l -> 'listing_note' -> 0 ->> 'author_id' = 'you'
			and l ->> 'created_by' = 'you'
			and l -> 'listing_hidden' = 'null'::jsonb
		from jsonb_array_elements(:'mira'::jsonb -> 'listing') l
		where l ->> 'address' = 'Exportgatan 1'),
	'a listing comes with its sources, images, status history and notes'
);

-- Authorship: the other member is never named or identified.
select test.assert(
	(select l -> 'listing_note' -> 0 ->> 'body' = 'Nils tycker det är dyrt'
			and l -> 'listing_note' -> 0 ->> 'author_id' = 'other member'
			and l -> 'listing_status' -> 0 ->> 'changed_by' = 'other member'
			and l -> 'listing_hidden' ->> 'hidden_by' = 'other member'
			and l ->> 'created_by' = 'other member'
		from jsonb_array_elements(:'mira'::jsonb -> 'listing') l
		where l ->> 'address' = 'Nilsvägen 2'),
	'the other member''s notes, statuses and listings say "other member"'
);
select test.assert(
	:'mira' not like '%00000000-0000-0000-0000-000000000302%'
		and (:'mira'::jsonb - 'household_invitation')::text not like '%nils@example.com%'
		and :'mira' not like '%Nils Fastigheter%',
	'the other member''s id, suggestions and (outside the invitation Mira typed) email are not in the export'
);

-- Other households.
select test.assert(
	:'mira' not like '%Annanstans%' and :'mira' not like '%Olofs%'
		and :'mira' not like '%Olofstad%' and :'mira' not like '%olof@example.com%'
		and :'mira' not like '%gäst@example.com%'
		and :'mira' not like '%00000000-0000-0000-0000-000000000303%',
	'nothing from another household is in the export'
);

-- Credentials never leave.
select test.assert(
	:'mira' not like '%' || :'mira_token' || '%'
		and :'mira' not like '%' || :'olof_token' || '%'
		and :'mira' not like '%endpoint-secret%'
		and :'mira' not like '%p256dh-secret%'
		and :'mira' not like '%auth-secret%'
		and :'mira' not like '%push.example.com%'
		and :'mira' not like '%RAWPAYLOADMARKER%'
		and :'mira' not like '%OLOFRAWMARKER%'
		and :'mira' !~ '"(token|endpoint|p256dh|auth|raw_payload)"',
	'no share-link token, push endpoint or key and no raw payload is in the export'
);

-- Share links: without the token, with views as timestamps.
select test.assert(
	jsonb_array_length(:'mira'::jsonb -> 'share_link') = 1
		and :'mira'::jsonb -> 'share_link' -> 0 ->> 'label' = 'Exportlänken'
		and :'mira'::jsonb -> 'share_link' -> 0 -> 'fields' = '["names", "income"]'::jsonb
		and :'mira'::jsonb -> 'share_link' -> 0 ->> 'created_by' = 'you'
		and :'mira'::jsonb -> 'share_link' -> 0 ->> 'revoked_at' is null
		and (:'mira'::jsonb -> 'share_link' -> 0 ->> 'view_count')::int = 1
		and jsonb_array_length(:'mira'::jsonb -> 'share_link' -> 0 -> 'views') = 1
		and not :'mira'::jsonb -> 'share_link' -> 0 ? 'token',
	'a share link is exported without its token, with its views'
);

-- What was sent to the member, and nobody else's.
select test.assert(
	jsonb_array_length(:'mira'::jsonb -> 'push_subscription') = 1
		and :'mira'::jsonb -> 'push_subscription' -> 0 ? 'created_at'
		and jsonb_array_length(:'mira'::jsonb -> 'alert') = 1
		and (:'mira'::jsonb -> 'alert' -> 0 ->> 'score')::int = 81
		and jsonb_array_length(:'mira'::jsonb -> 'reminder') = 1
		and :'mira'::jsonb -> 'reminder' -> 0 ->> 'kind' = 'saved'
		and jsonb_array_length(:'mira'::jsonb -> 'notification') = 1
		and :'mira'::jsonb -> 'notification' -> 0 ->> 'title' = 'Mira får detta'
		and :'mira' not like '%Nils får detta%'
		and :'mira' not like '%"score": 82%',
	'devices, alerts, reminders and notifications are the member''s own'
);
select test.assert(
	(:'mira'::jsonb -> 'app_admin') = 'true'::jsonb
		and jsonb_array_length(:'mira'::jsonb -> 'landlord_suggestion') = 1
		and :'mira'::jsonb -> 'landlord_suggestion' -> 0 ->> 'name' = 'Miras Bostäder'
		and jsonb_array_length(:'mira'::jsonb -> 'household_invitation') = 1
		and :'mira'::jsonb -> 'household_invitation' -> 0 ->> 'email' = 'nils@example.com'
		and :'mira'::jsonb -> 'household_invitation' -> 0 ->> 'accepted_at' is not null,
	'admin status, own suggestions and own invitations are in the export'
);

-- Nils sees his own side.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000302"}', false);
set role authenticated;
select public.export_my_data()::text as nils \gset
reset role;
select test.assert(
	(:'nils'::jsonb -> 'finance_profile' ->> 'monthly_income')::int = 31337
		and :'nils' !~ '[ "]41234\M' and :'nils' not like '%Miras Bolag%'
		and :'nils' not like '%Mira får detta%'
		and :'nils' not like '%mira@example.com%'
		and :'nils' not like '%00000000-0000-0000-0000-000000000301%'
		and :'nils' not like '%Miras Bostäder%'
		and (:'nils'::jsonb -> 'app_admin') = 'false'::jsonb
		and jsonb_array_length(:'nils'::jsonb -> 'household_invitation') = 0
		and (select l -> 'listing_note' -> 0 ->> 'author_id' = 'you'
			from jsonb_array_elements(:'nils'::jsonb -> 'listing') l
			where l ->> 'address' = 'Nilsvägen 2')
		and (select l -> 'listing_note' -> 0 ->> 'author_id' = 'other member'
			from jsonb_array_elements(:'nils'::jsonb -> 'listing') l
			where l ->> 'address' = 'Exportgatan 1')
		and :'nils' not like '%' || :'mira_token' || '%',
	'the other member''s export holds their own data and not Mira''s'
);

-- Olof's export holds his household and not Mira's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000303"}', false);
set role authenticated;
select public.export_my_data()::text as olof \gset
reset role;
select test.assert(
	jsonb_array_length(:'olof'::jsonb -> 'listing') = 1
		and :'olof'::jsonb -> 'listing' -> 0 ->> 'address' = 'Annanstans 9'
		and :'olof' like '%Olofs hemliga anteckning%'
		and :'olof' not like '%Exportgatan%' and :'olof' not like '%Mira%'
		and :'olof' not like '%Exportmall%',
	'a member of another household gets only that household''s data'
);

-- Someone without a household gets a valid export with empty household parts.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000304"}', false);
set role authenticated;
select public.export_my_data()::text as pia \gset
reset role;
select test.assert(
	:'pia'::jsonb -> 'profile' ->> 'email' = 'pia@example.com'
		and :'pia'::jsonb -> 'profile' -> 'household_id' = 'null'::jsonb
		and :'pia'::jsonb -> 'household' = 'null'::jsonb
		and :'pia'::jsonb -> 'finance_profile' = 'null'::jsonb
		and :'pia'::jsonb -> 'listing' = '[]'::jsonb
		and :'pia'::jsonb -> 'search_area' = '[]'::jsonb
		and :'pia'::jsonb -> 'message_template' = '[]'::jsonb
		and :'pia'::jsonb -> 'share_link' = '[]'::jsonb
		and :'pia'::jsonb -> 'alert' = '[]'::jsonb,
	'a user without a household gets a valid export with empty household sections'
);
