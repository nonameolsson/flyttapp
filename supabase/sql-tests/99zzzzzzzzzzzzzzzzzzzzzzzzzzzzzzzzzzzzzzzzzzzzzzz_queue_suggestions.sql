-- Tests for suggested queues (issue #222, spec 7.14). Alice is an admin; Kim
-- and Lo share a household (see the housing queue tests).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(select has_queue and queue_url like 'https://%' from public.landlord where id = 'simrishamns_bostader'),
	'a landlord whose queue was read has the page to join it'
);
select test.assert(
	(select queue_renew_months = 6 and not queue_costs from public.landlord where id = 'heimstaden')
		and (select queue_costs from public.landlord where id = 'skb'),
	'what the rules say about renewal and cost is known'
);
select test.assert(
	(select not has_queue and queue_url is null from public.landlord where id = 'trianon'),
	'a landlord without a queue says so'
);
select test.assert(
	(select has_queue is null from public.landlord where id = 'hkm'),
	'a landlord whose page does not say is not known'
);

-- The admin sets the queue; a save without it leaves it alone.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.admin_save_landlord(
	'kovard', 'Kövärden', 'Ystad', null, true, null, 'yes', ' https://example.se/ko '
);
select test.assert(
	(select has_queue and queue_url = 'https://example.se/ko' from public.landlord where id = 'kovard'),
	'an admin adds a landlord with its queue'
);
select public.admin_save_landlord(
	'kovard', 'Kövärden', 'Ystad', null, false, null, 'yes', 'https://example.se/ko', 6, true
);
select public.admin_save_landlord('kovard', 'Kövärden AB', 'Ystad', null, false);
select test.assert(
	(select has_queue and queue_url = 'https://example.se/ko' and queue_renew_months = 6 and queue_costs from public.landlord where id = 'kovard'),
	'a save that does not mention the queue keeps it'
);
select test.assert_raises(
	$$select public.admin_save_landlord('kovard', 'K', 'Ystad', null, false, null, 'yes', 'http://example.se')$$,
	'check constraint',
	'the page to join must be https'
);
select test.assert_raises(
	$$select public.admin_save_landlord('kovard', 'K', 'Ystad', null, false, null, 'yes', null, 37)$$,
	'check constraint',
	'a renewal is at most 36 months away'
);
select test.assert_raises(
	$$select public.admin_save_landlord('kovard', 'K', 'Ystad', null, false, null, 'maybe')$$,
	'invalid_queue',
	'only yes, no and unknown are answers'
);
select public.admin_save_landlord('kovard', 'Kövärden', 'Ystad', null, false, null, 'no', 'https://example.se/ko', 6, true);
select test.assert(
	(select not has_queue and queue_url is null and queue_renew_months is null and not queue_costs from public.landlord where id = 'kovard'),
	'without a queue there is nothing more to say about it'
);
select public.admin_save_landlord('kovard', 'Kövärden', 'Ystad', null, false, null, 'unknown');
select test.assert(
	(select has_queue is null from public.landlord where id = 'kovard'),
	'the queue can be set back to not known'
);
reset role;

-- Kim hides two and shows one again; Lo's own list is untouched.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.admin_save_landlord('kovard', 'K', 'Ystad', null, false, null, 'yes')$$,
	'not_admin',
	'a member cannot change the catalog'
);
select public.set_queue_suggestion_hidden('balder', true);
select public.set_queue_suggestion_hidden('heimstaden', true);
select public.set_queue_suggestion_hidden('balder', true);
select test.assert(
	(select hidden_queue_suggestions = '{heimstaden,balder}' from public.user_preferences where user_id = auth.uid()),
	'a landlord is hidden once'
);
select public.set_queue_suggestion_hidden('heimstaden', false);
select test.assert(
	public.export_my_data() -> 'user_preferences' -> 'hidden_queue_suggestions' = '["balder"]',
	'what is hidden is in the download'
);
select test.assert_raises(
	$$select public.set_queue_suggestion_hidden('finns_inte', true)$$,
	'not_found',
	'only a landlord in the catalog can be hidden'
);
reset role;
select test.assert(
	(select hidden_queue_suggestions = '{}' from public.user_preferences
		where user_id = '00000000-0000-0000-0000-000000000402'),
	'the other member keeps their own suggestions'
);

set role anon;
select test.assert_raises(
	$$select public.set_queue_suggestion_hidden('balder', true)$$,
	'permission denied',
	'anon cannot hide anything'
);
reset role;

-- "Not needed" and "not known" are two answers; an interval is a third.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000401"}', false);
set role authenticated;
insert into public.housing_queue (user_id, name, joined_on, renew_every_months, never_renew) values
	(auth.uid(), 'Aldrig-kön', '2026-01-01', null, true),
	(auth.uid(), 'Båda-kön', '2026-01-01', 6, true);
-- As the app before this migration saves it.
insert into public.housing_queue (user_id, name, joined_on, renew_every_months)
	values (auth.uid(), 'Okänd-kön', '2026-01-01', null);
select test.assert(
	(select never_renew from public.housing_queue where name = 'Aldrig-kön')
		and (select not never_renew from public.housing_queue where name = 'Okänd-kön'),
	'a queue that needs no renewal is told from one nobody knows about'
);
select test.assert(
	(select not never_renew from public.housing_queue where name = 'Båda-kön'),
	'a queue with an interval is never "not needed"'
);
update public.housing_queue set renew_every_months = 12 where name = 'Aldrig-kön';
select test.assert(
	(select not never_renew from public.housing_queue where name = 'Aldrig-kön'),
	'giving an interval takes "not needed" back'
);
delete from public.housing_queue where name in ('Aldrig-kön', 'Båda-kön', 'Okänd-kön');
reset role;
