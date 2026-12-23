-- Tests for whose queue place an application used (spec 7.3, 7.14). Ines and
-- Joar share a household, Kerstin has another. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000269a01', 'ines.queue@example.com'),
	('00000000-0000-0000-0000-000000269a02', 'joar.queue@example.com'),
	('00000000-0000-0000-0000-000000269a03', 'kerstin.queue@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-000000269b01', 'Köhemmet'),
	('00000000-0000-0000-0000-000000269b02', 'Grannkön');
update public.profile set household_id = '00000000-0000-0000-0000-000000269b01'
	where id in ('00000000-0000-0000-0000-000000269a01', '00000000-0000-0000-0000-000000269a02');
update public.profile set household_id = '00000000-0000-0000-0000-000000269b02'
	where id = '00000000-0000-0000-0000-000000269a03';
insert into public.listing (id, household_id, address, rent_sek, rooms) values
	('00000000-0000-0000-0000-000000269c01', '00000000-0000-0000-0000-000000269b01', 'Kögatan 1', 9000, 3);

-- Ines applies with Joar's place.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000269a01"}', false);
set role authenticated;
insert into public.listing_status (listing_id, status, queue_place_of)
values (
	'00000000-0000-0000-0000-000000269c01', 'applied', '00000000-0000-0000-0000-000000269a02'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, queue_place_of)
		values ('00000000-0000-0000-0000-000000269c01', 'applied',
			'00000000-0000-0000-0000-000000269a03')$$,
	'row-level security',
	'someone outside the household has no queue place here'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, queue_place_of)
		values ('00000000-0000-0000-0000-000000269c01', 'saved',
			'00000000-0000-0000-0000-000000269a01')$$,
	'listing_status_queue_place_after_applying',
	'a home only saved uses no queue place'
);
select test.assert_raises(
	$$insert into public.listing_status (listing_id, status, queue_place_both)
		values ('00000000-0000-0000-0000-000000269c01', 'saved', true)$$,
	'listing_status_queue_place_after_applying',
	'nor both places'
);

-- Either member can correct it, and nothing else in the history.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000269a02"}', false);
update public.listing_status set queue_place_of = '00000000-0000-0000-0000-000000269a01';
select test.assert(
	(select queue_place_of = '00000000-0000-0000-0000-000000269a01' from public.listing_status),
	'the other member can correct whose place it was'
);
select test.assert_raises(
	$$update public.listing_status set queue_place_of = '00000000-0000-0000-0000-000000269a03'$$,
	'row-level security',
	'a correction cannot name someone outside the household'
);
select test.assert_raises(
	$$update public.listing_status set status = 'signed'$$,
	'permission denied',
	'the status itself is still never edited'
);

-- Both can have registered, which is not one member's place.
select test.assert_raises(
	$$update public.listing_status set queue_place_both = true$$,
	'listing_status_queue_place_one_answer',
	'both and one member at once is no answer'
);
update public.listing_status set queue_place_of = null, queue_place_both = true;
select test.assert(
	(select queue_place_both from public.listing_status),
	'either member can say that both registered'
);
update public.listing_status
	set queue_place_both = false, queue_place_of = '00000000-0000-0000-0000-000000269a01';

-- The data download says who without the id.
select test.assert(
	public.export_my_data()::text like '%"queue_place_of": "other member"%',
	'the download says it was the other member''s place'
);

-- A home can go straight to a viewing: the place is then noted on that line.
insert into public.listing_status (listing_id, status)
values ('00000000-0000-0000-0000-000000269c01', 'viewing_booked');
update public.listing_status set queue_place_of = '00000000-0000-0000-0000-000000269a02'
	where status = 'viewing_booked';
select test.assert(
	(select queue_place_of = '00000000-0000-0000-0000-000000269a02' from public.listing_status
		where status = 'viewing_booked'),
	'the place can be noted after a viewing was booked'
);
select public.undo_listing_status(id) from public.listing_status where status = 'viewing_booked';

-- Another household can neither read nor change it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000269a03"}', false);
update public.listing_status set queue_place_of = null;
reset role;
select test.assert(
	(select queue_place_of = '00000000-0000-0000-0000-000000269a01' from public.listing_status
		where listing_id = '00000000-0000-0000-0000-000000269c01'),
	'a neighbour changes nothing'
);

-- Undoing the application takes the queue place with it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000269a01"}', false);
set role authenticated;
select public.undo_listing_status(id) from public.listing_status;
select test.assert(
	(select count(*) from public.listing_status) = 0,
	'undo takes back the application and its queue place together'
);
reset role;
