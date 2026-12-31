-- Tests for telling the other member about new notes (spec 7.4).
-- Nora and Nils share a household. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000000f7', 'nora@example.com'),
	('00000000-0000-0000-0000-0000000000f8', 'nils@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000ff01', 'Anteckningshemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000ff01', display_name = 'Nora'
	where id = '00000000-0000-0000-0000-0000000000f7';
update public.profile set household_id = '00000000-0000-0000-0000-00000000ff01', display_name = 'Nils'
	where id = '00000000-0000-0000-0000-0000000000f8';
insert into public.listing (id, household_id, address) values
	('00000000-0000-0000-0000-00000000ffa1', '00000000-0000-0000-0000-00000000ff01', 'Lappgatan 1');
delete from public.note_notice;

-- The function's answer for Nils, a minute later.
create function test.note_homes()
returns jsonb
language sql
as $$
	update public.note_notice set created_at = created_at - interval '1 minute';
	select coalesce((
		select r -> 'homes' from jsonb_array_elements(public.pending_note_notices()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-0000000000f8'
	), '[]'::jsonb);
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f7"}', false);
set role authenticated;
insert into public.listing_note (listing_id, body) values ('00000000-0000-0000-0000-00000000ffa1', 'Första');
insert into public.listing_note (listing_id, body) values ('00000000-0000-0000-0000-00000000ffa1', 'Andra');
insert into public.listing_note (listing_id, body, written_by_app)
	values ('00000000-0000-0000-0000-00000000ffa1', 'Skickat meddelande', true);
select test.assert_raises('select * from public.note_notice', 'permission denied', 'members cannot read the note queue');
select test.assert_raises('select public.pending_note_notices()', 'permission denied', 'members cannot read what is to be sent about notes');
reset role;
select test.assert(
	(select count(*) = 2 and bool_and(user_id = '00000000-0000-0000-0000-0000000000f8') from public.note_notice),
	'only the other member is queued, and not for a note the app wrote'
);
set role service_role;
select test.assert(public.pending_note_notices() = '[]'::jsonb, 'a note waits while it can be removed');
reset role;
select test.assert(
	(select jsonb_array_length(h) = 1
			and jsonb_array_length(h -> 0 -> 'notices') = 2
			and h -> 0 -> 'notices' -> 1 ->> 'body' = 'Andra'
			and h -> 0 ->> 'author_name' = 'Nora'
			and h -> 0 -> 'listing' ->> 'address' = 'Lappgatan 1'
		from test.note_homes() h),
	'several notes on a home are one entry, oldest first'
);

insert into public.listing_hidden (listing_id, household_id)
	values ('00000000-0000-0000-0000-00000000ffa1', '00000000-0000-0000-0000-00000000ff01');
select test.assert(public.pending_note_notices() = '[]'::jsonb, 'notes on a hidden listing are left out');
delete from public.listing_hidden where listing_id = '00000000-0000-0000-0000-00000000ffa1';

set role authenticated;
delete from public.listing_note where listing_id = '00000000-0000-0000-0000-00000000ffa1';
reset role;
select test.assert(not exists (select 1 from public.note_notice), 'a removed note sends nothing');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f8"}', false);
set role authenticated;
update public.user_preferences set notify_notes = false;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f7"}', false);
insert into public.listing_note (listing_id, body) values ('00000000-0000-0000-0000-00000000ffa1', 'Tredje');
reset role;
select test.assert(not exists (select 1 from public.note_notice), 'a member who turned it off is not queued');

insert into public.notification (user_id, kind, listing_id, title, body, url) values
	('00000000-0000-0000-0000-0000000000f8', 'note', '00000000-0000-0000-0000-00000000ffa1', 'x', '', '/');
select test.assert(true, 'the note kind is allowed');

insert into public.notification (user_id, kind, listing_id, note_id, title, body, url)
	select '00000000-0000-0000-0000-0000000000f8', 'note', listing_id, id, 'Med anteckning', body, '/'
	from public.listing_note where body = 'Tredje';
delete from public.listing_note where body = 'Tredje';
select test.assert(
	not exists (select 1 from public.notification where title = 'Med anteckning'),
	'a removed note takes its notification with it'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f8"}', false);
set role authenticated;
update public.user_preferences set notify_notes = true;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f7"}', false);
insert into public.listing_note (listing_id, body, written_during)
	values ('00000000-0000-0000-0000-00000000ffa1', 'På visningen', 'viewing');
reset role;
select test.assert(test.note_homes() = '[]'::jsonb, 'a note from a viewing waits while the writer may still be there');
select test.assert(
	(select jsonb_array_length(r -> 'homes') = 1
		from jsonb_array_elements(public.pending_note_notices('00000000-0000-0000-0000-00000000ffa1', true)) r),
	'it is told once the writer has left the checklist'
);
update public.note_notice set created_at = created_at - interval '10 minutes';
select test.assert(jsonb_array_length(test.note_homes()) = 1, 'or after ten quiet minutes');
delete from public.listing_note where listing_id = '00000000-0000-0000-0000-00000000ffa1';

set role authenticated;
insert into public.listing_note (listing_id, body, written_during)
	values ('00000000-0000-0000-0000-00000000ffa1', 'Mörkt kök', 'impression');
reset role;
select test.assert(
	(select h -> 0 -> 'notices' -> 0 -> 'body' = 'null'::jsonb from test.note_homes() h),
	'an impression keeps its words from a member who has not rated'
);
insert into public.listing_rating (listing_id, household_id, user_id, overall) values
	('00000000-0000-0000-0000-00000000ffa1', '00000000-0000-0000-0000-00000000ff01',
		'00000000-0000-0000-0000-0000000000f8', 4);
select test.assert(
	(select h -> 0 -> 'notices' -> 0 ->> 'body' = 'Mörkt kök' from test.note_homes() h),
	'and shows them after the rating'
);

drop function test.note_homes();
