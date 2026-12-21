-- Tests for listing status, notes and hiding (spec 7.3) and their RLS.
-- Runs after 20_listings.sql, which leaves fetched listings "Testgatan 1" and
-- "Provvägen 2" in both households. All data here is made up.

\set ON_ERROR_STOP on
\set QUIET on

-- Anonymous visitors see nothing.
set role anon;
select test.assert_raises('select * from public.listing_status', 'permission denied', 'anon cannot read statuses');
select test.assert_raises('select * from public.listing_note', 'permission denied', 'anon cannot read notes');
select test.assert_raises('select * from public.listing_hidden', 'permission denied', 'anon cannot read hidden listings');
reset role;

-- Alice saves a listing, then books a viewing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status)
select id, 'saved' from public.listing where address = 'Testgatan 1';
insert into public.listing_status (listing_id, status, viewing_at)
select id, 'viewing_booked', '2027-01-10 14:00+01' from public.listing where address = 'Testgatan 1';
select test.assert(
	(select count(*) from public.listing_status) = 2,
	'Alice sees her household''s status history'
);
select test.assert(
	(select status = 'viewing_booked' and changed_by = auth.uid()
		and household_id = private.current_household_id()
		from public.listing_status order by changed_at desc limit 1),
	'the latest change records the status, who made it and the household'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, viewing_at)
		select id, 'applied', now() from public.listing where address = 'Testgatan 1'$$,
	'check constraint',
	'a viewing time is only allowed with "viewing booked"'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status)
		select id, 'maybe' from public.listing where address = 'Testgatan 1'$$,
	'check constraint',
	'unknown statuses are refused'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, changed_by)
		select id, 'saved', '00000000-0000-0000-0000-00000000000b' from public.listing
		where address = 'Testgatan 1'$$,
	'permission denied',
	'a status change cannot be made in someone else''s name'
);
select test.assert_raises(
	$$update public.listing_status set status = 'signed'$$,
	'permission denied',
	'the status history cannot be edited'
);
select test.assert_raises(
	'delete from public.listing_status',
	'permission denied',
	'the status history cannot be deleted'
);

-- Undo takes back only one's own latest change, while it is fresh.
insert into public.listing_status (listing_id, status)
select id, 'rejected' from public.listing where address = 'Testgatan 1';
select test.assert_raises(
	$$select public.undo_listing_status(id) from public.listing_status where status = 'saved'$$,
	'status_not_undoable',
	'an earlier change cannot be undone'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
select test.assert_raises(
	$$select public.undo_listing_status(id) from public.listing_status where status = 'rejected'$$,
	'status_not_undoable',
	'Bob cannot undo Alice''s change'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
reset role;
update public.listing_status set changed_at = changed_at - interval '11 minutes';
set role authenticated;
select test.assert_raises(
	$$select public.undo_listing_status(id) from public.listing_status where status = 'rejected'$$,
	'status_not_undoable',
	'an old change cannot be undone'
);
reset role;
update public.listing_status set changed_at = changed_at + interval '11 minutes';
set role authenticated;
select public.undo_listing_status(id) from public.listing_status where status = 'rejected';
select test.assert(
	(select count(*) from public.listing_status) = 2
		and (select status = 'viewing_booked' from public.listing_status
			order by changed_at desc limit 1),
	'undoing the latest change brings back the status before it'
);

-- Alice adds a note and hides a listing.
insert into public.listing_note (listing_id, body)
select id, 'Ring hyresvärden om parkering.' from public.listing where address = 'Testgatan 1';
select test.assert(
	(select author_id = auth.uid() from public.listing_note),
	'a note records its author'
);
select test.assert_raises(
	$$insert into public.listing_note (listing_id, body)
		select id, '   ' from public.listing where address = 'Testgatan 1'$$,
	'check constraint',
	'empty notes are refused'
);
insert into public.listing_hidden (listing_id)
select id from public.listing where address = 'Provvägen 2';
select test.assert(
	(select count(*) from public.listing_hidden) = 1,
	'Alice can hide a listing'
);
reset role;

-- Bob, in the same household, sees all of it, cannot delete Alice's note,
-- and can show the hidden listing again.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing_status) = 2
		and (select count(*) from public.listing_note) = 1
		and (select count(*) from public.listing_hidden) = 1,
	'Bob sees the household''s statuses, notes and hidden listings'
);
delete from public.listing_note;
select test.assert(
	(select count(*) from public.listing_note) = 1,
	'Bob cannot delete Alice''s note'
);
insert into public.listing_note (listing_id, body)
select id, 'Visning bokad, jag tar med måttband.' from public.listing where address = 'Testgatan 1';
delete from public.listing_note where author_id = auth.uid();
select test.assert(
	(select count(*) from public.listing_note) = 1,
	'Bob can delete his own note'
);
delete from public.listing_hidden;
select test.assert(
	(select count(*) from public.listing_hidden) = 0,
	'Bob can show a hidden listing again'
);
reset role;

-- Carol sees none of it and cannot write to the other household's listings.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.listing_status) = 0
		and (select count(*) from public.listing_note) = 0,
	'Carol sees no statuses or notes from the other household'
);
reset role;
create temp table other_listing as
select l.id from public.listing l
join public.profile p on p.household_id = l.household_id
where p.id = '00000000-0000-0000-0000-00000000000a' and l.address = 'Testgatan 1';
grant select on other_listing to authenticated;
set role authenticated;
select test.assert_raises(
	'insert into public.listing_status (listing_id, status) select id, ''saved'' from other_listing',
	'row-level security',
	'Carol cannot set the status of another household''s listing'
);
select test.assert_raises(
	'insert into public.listing_note (listing_id, body) select id, ''x'' from other_listing',
	'row-level security',
	'Carol cannot add notes to another household''s listing'
);
select test.assert_raises(
	'insert into public.listing_hidden (listing_id) select id from other_listing',
	'row-level security',
	'Carol cannot hide another household''s listing'
);
reset role;

-- Deleting a listing deletes its statuses and notes.
delete from public.listing where id in (select id from other_listing);
select test.assert(
	(select count(*) from public.listing_status) = 0 and (select count(*) from public.listing_note) = 0,
	'statuses and notes go with their listing'
);
