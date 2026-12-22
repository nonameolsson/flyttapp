-- Tests for in-app notifications (spec 7.4, 7.7). Alice and Carol are in
-- different households (10_household.sql). All text is made up.

\set ON_ERROR_STOP on
\set QUIET on

-- The fetch endpoint records two notifications for Alice and one for Carol.
insert into public.notification (user_id, kind, listing_id, title, body, url)
select '00000000-0000-0000-0000-00000000000a', 'alert', id, 'Ny bostad: 82/100', '9 000 kr/mån', '/listings/' || id
from public.listing
where household_id = (select household_id from public.profile
	where id = '00000000-0000-0000-0000-00000000000a')
limit 1;
insert into public.notification (user_id, kind, title, body, url) values
	('00000000-0000-0000-0000-00000000000a', 'alert_summary', '4 nya bostäder', 'Bästa 90/100', '/?new=a,b'),
	('00000000-0000-0000-0000-00000000000c', 'reminder_summary', '5 påminnelser', 'Öppna appen', '/');

set role service_role;

select test.assert_raises(
	$$insert into public.notification (user_id, kind, title, body, url)
		values ('00000000-0000-0000-0000-00000000000a', 'alert', 'X', '', 'https://example.com')$$,
	'check constraint',
	'a link to another site is refused'
);
select test.assert_raises(
	$$insert into public.notification (user_id, kind, title, body, url)
		values ('00000000-0000-0000-0000-00000000000a', 'alert', 'X', '', '//example.com')$$,
	'check constraint',
	'a protocol-relative link is refused'
);
reset role;

-- Alice sees only her own, unread.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.notification) = 2
		and (select count(*) from public.notification where read_at is null) = 2,
	'a member sees her own notifications, unread'
);

-- She can open one, which is kept apart from having seen it (spec 7.4).
update public.notification set opened_at = now() where kind = 'alert';
select test.assert(
	(select count(*) from public.notification where opened_at is not null and read_at is null) = 1,
	'a member can mark a notification opened'
);

-- She can mark them read, but not change anything else or add any.
update public.notification set read_at = now() where kind = 'alert';
select test.assert(
	(select count(*) from public.notification where read_at is null) = 1,
	'a member can mark a notification read'
);
select test.assert_raises(
	$$update public.notification set title = 'Ändrad'$$,
	'permission denied',
	'a member cannot change the text'
);
select test.assert_raises(
	$$insert into public.notification (user_id, kind, title, body, url)
		values (auth.uid(), 'alert', 'X', '', '/')$$,
	'permission denied',
	'a member cannot add notifications'
);
select test.assert_raises(
	$$delete from public.notification$$,
	'permission denied',
	'a member cannot delete notifications'
);

-- Marking everything read does not touch Carol's.
update public.notification set read_at = now() where read_at is null;
reset role;
select test.assert(
	(select read_at is null from public.notification
		where user_id = '00000000-0000-0000-0000-00000000000c'),
	'another member''s notifications are untouched'
);

-- Carol sees only hers.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.notification) = 1,
	'members cannot read other members'' notifications'
);
reset role;

-- Anonymous visitors see nothing.
set role anon;
select test.assert_raises(
	'select * from public.notification',
	'permission denied',
	'anonymous visitors cannot read notifications'
);
reset role;

-- A replay of the setup steps tells the other member that the household's
-- name or town changed (spec 7.1).
set role service_role;
insert into public.notification (user_id, kind, title, body, url) values
	('00000000-0000-0000-0000-00000000000a', 'household_changed', 'Bo nytt i Ystad', 'Carl ändrade hushållets ort.', '/search/areas');
reset role;
