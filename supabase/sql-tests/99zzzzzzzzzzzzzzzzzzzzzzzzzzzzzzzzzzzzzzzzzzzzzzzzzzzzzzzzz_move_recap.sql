-- Tests for the recap of a move (spec 7.19, issue #436). Rut and Roy share a household, Ulf
-- has his own. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4370a01', 'rut.recap@example.com'),
	('00000000-0000-0000-0000-0000e4370a02', 'roy.recap@example.com'),
	('00000000-0000-0000-0000-0000e4370a03', 'ulf.recap@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4370c01', 'Ruthemmet'),
	('00000000-0000-0000-0000-0000e4370c02', 'Ulfhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4370c01'
	where id in ('00000000-0000-0000-0000-0000e4370a01', '00000000-0000-0000-0000-0000e4370a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4370c02'
	where id = '00000000-0000-0000-0000-0000e4370a03';

-- A time some days from today. The move was yesterday, so that its ticks can be there.
create function pg_temp.at(p_days integer, p_clock text) returns timestamptz language sql as $$
	select ((now() at time zone 'Europe/Stockholm')::date + p_days + p_clock::time)
		at time zone 'Europe/Stockholm';
$$;
create function pg_temp.photo(n integer) returns uuid language sql immutable as $$
	select ('00000000-0000-4000-a000-' || lpad(n::text, 12, '0'))::uuid;
$$;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4370b01', '00000000-0000-0000-0000-0000e4370c01', 'Exempelgatan 5', 'apartment'),
	('00000000-0000-0000-0000-0000e4370b02', '00000000-0000-0000-0000-0000e4370c02', 'Exempelgatan 6', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4370d01', '00000000-0000-0000-0000-0000e4370c01',
		'00000000-0000-0000-0000-0000e4370b01', (now() at time zone 'Europe/Stockholm')::date - 1),
	('00000000-0000-0000-0000-0000e4370d02', '00000000-0000-0000-0000-0000e4370c02',
		'00000000-0000-0000-0000-0000e4370b02', (now() at time zone 'Europe/Stockholm')::date - 1);

-- 1 to 3 are saved, 4 is a friend's that nobody has saved, 5 never arrived, 6 is Ulf's.
insert into public.move_photo (id, plan_id, household_id, guest_id, uploaded_by, taken_at)
select pg_temp.photo(n),
	case when n = 6 then '00000000-0000-0000-0000-0000e4370d02'::uuid
		else '00000000-0000-0000-0000-0000e4370d01'::uuid end,
	'00000000-0000-0000-0000-0000e4370c01', gen_random_uuid(), null,
	case n when 1 then pg_temp.at(-1, '14:05') when 2 then pg_temp.at(-1, '09:30') end
from generate_series(1, 6) n;
update public.move_photo set uploaded_at = now() where id <> pg_temp.photo(5) and id in (
	select pg_temp.photo(n) from generate_series(1, 6) n);
update public.move_photo set saved_at = now() where id in (
	pg_temp.photo(1), pg_temp.photo(2), pg_temp.photo(3), pg_temp.photo(5), pg_temp.photo(6));

create function pg_temp.seen() returns jsonb language sql as $$
	select public.shared_move_recap(
		(select token from public.move_recap where plan_id = '00000000-0000-0000-0000-0000e4370d01'));
$$;
create function pg_temp.numbers() returns jsonb language sql as $$
	select private.recap_numbers('00000000-0000-0000-0000-0000e4370d01');
$$;

-- Outside the household nobody gets near it.
set role anon;
select test.assert_raises('select * from public.move_recap', 'permission denied', 'anon cannot read recaps');
select test.assert_raises(
	$$select public.preview_move_recap('00000000-0000-0000-0000-0000e4370b01')$$,
	'permission denied', 'nor preview one');
select test.assert_raises(
	$$select * from public.shared_recap_photo(repeat('0', 64), gen_random_uuid())$$,
	'permission denied', 'nor ask for a file');
reset role;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4370a03"}', false);
select test.assert(
	public.preview_move_recap('00000000-0000-0000-0000-0000e4370b01') is null,
	'another household has nothing to preview');
select test.assert_raises(
	$$select public.save_move_recap('00000000-0000-0000-0000-0000e4370b01', array[pg_temp.photo(1)], null, '', 'sv', true)$$,
	'not_found', 'nor can it make a recap of it');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4370a01"}', false);
select test.assert(
	(select jsonb_agg(p ->> 'id') = jsonb_build_array(pg_temp.photo(2), pg_temp.photo(1), pg_temp.photo(3))
		from jsonb_array_elements(
			public.preview_move_recap('00000000-0000-0000-0000-0000e4370b01') -> 'photos') p),
	'the saved photos that have arrived, as they were taken and those without a time last');
select test.assert_raises(
	$$insert into public.move_recap (plan_id, household_id, photo_ids, expires_at)
		values ('00000000-0000-0000-0000-0000e4370d01', '00000000-0000-0000-0000-0000e4370c01',
			array[pg_temp.photo(4)], now() + interval '1 year')$$,
	'permission denied', 'a recap is made by the function only');
select test.assert_raises(
	$$select public.save_move_recap('00000000-0000-0000-0000-0000e4370b01', array[pg_temp.photo(4), pg_temp.photo(5), pg_temp.photo(6)], null, '', 'sv', true)$$,
	'recap_empty', 'one of photos that are not saved, not there or not theirs is none');
select test.assert_raises(
	$$select public.save_move_recap('00000000-0000-0000-0000-0000e4370b01', array[pg_temp.photo(1)], null, '19900101-1234', 'sv', true)$$,
	'invalid_recap', 'no personal identity number in the greeting');
select public.save_move_recap('00000000-0000-0000-0000-0000e4370b01',
	array[pg_temp.photo(1), pg_temp.photo(2), pg_temp.photo(4), pg_temp.photo(6)], pg_temp.photo(4),
	'  Tack!  ', 'sv', true);
select test.assert(
	(select cardinality(photo_ids) = 2 and cover_id is null and greeting = 'Tack!'
		and expires_at between now() + interval '29 days' and now() + interval '31 days'
		from public.move_recap),
	'only the saved ones are in it, and it ends after thirty days');
select pg_temp.seen();
reset role;
select test.assert((select views = 0 from public.move_recap), 'a member''s own look is not counted');

-- Whoever has the link.
select set_config('request.jwt.claims', '{}', false);
select token as recap from public.move_recap \gset
set role anon;
select test.assert(public.shared_move_recap(repeat('0', 64)) is null, 'an unknown link shows nothing');
select test.assert(
	(select array_agg(k order by k) = array['cover', 'expires_at', 'greeting', 'language', 'numbers', 'photos']
		from jsonb_object_keys(public.shared_move_recap(:'recap')) k),
	'the page gets these and no more');
select test.assert(
	(select bool_and((select array_agg(k order by k) from jsonb_object_keys(p) k) = array['day', 'id', 'time', 'when'])
			and jsonb_agg(p ->> 'time') = '["09:30", "14:05"]' and bool_and(p ->> 'day' = '0' and p ->> 'when' = 'move')
		from jsonb_array_elements(public.shared_move_recap(:'recap', false) -> 'photos') p),
	'of a photo the clock and the day of the move, never the date or who');
select test.assert(
	(select count(*) = 0 from jsonb_each(public.shared_move_recap(:'recap', false) -> 'numbers') n
		where n.value <> 'null'),
	'without ticks there are no numbers');
reset role;
select test.assert((select views = 1 from public.move_recap), 'a view is counted, a link preview is not');

set role service_role;
select test.assert(
	(select path like '%/move/' || pg_temp.photo(1) || '.jpg' from public.shared_recap_photo(:'recap', pg_temp.photo(1))),
	'the server gets the file of a photo in it');
select test.assert(
	not exists (select 1 from generate_series(3, 6) n, public.shared_recap_photo(:'recap', pg_temp.photo(n))),
	'and of no other, saved or not');
reset role;

select test.assert(
	(select array_agg(private.recap_time('00000000-0000-0000-0000-0000e4370d01', pg_temp.at(d, '10:00')) ->> 'when'
		order by d) = array['before', 'move', 'after'] from unnest(array[-2, -1, 0]) d),
	'a photo from another day is told apart from those of the move');

-- The numbers: twelve boxes to two rooms, as they were ticked.
insert into public.moving_box (id, plan_id, household_id, number, room, contents, out_at, in_at)
select gen_random_uuid(), '00000000-0000-0000-0000-0000e4370d01', '00000000-0000-0000-0000-0000e4370c01',
	n, case when n % 2 = 0 then 'Kök' else ' kök' end, 'Hemligt',
	pg_temp.at(-1, '09:00') + n * interval '1 minute', pg_temp.at(-1, '12:00') + n * interval '10 minutes'
from generate_series(1, 12) n;
select test.assert(pg_temp.numbers() @> jsonb_build_object(
		'boxes', 12, 'rooms', 1, 'pieces', null, 'minutes', 299,
		'first', jsonb_build_object('day', 0, 'time', '09:01'),
		'half', jsonb_build_object('day', 0, 'time', '13:00'),
		'last', jsonb_build_object('day', 0, 'time', '14:00')
	), 'boxes, rooms, how long it took and when');
update public.moving_box set in_at = null where number > 9;
select test.assert((pg_temp.numbers() ->> 'boxes')::int = 9 and pg_temp.numbers() -> 'half' = 'null',
	'only what was ticked is counted');
update public.moving_box set in_at = null where number > 8;
select test.assert(
	(select bool_and(n.value = 'null') from jsonb_each(pg_temp.numbers()) n),
	'too few ticks say nothing');
update public.moving_box set in_at = pg_temp.at(0, '00:01') where number > 8;
select test.assert(
	pg_temp.numbers() @> '{"boxes": 12, "minutes": null, "last": null, "half": null}'
		and pg_temp.numbers() -> 'first' <> 'null',
	'a tick the day after the move is no time of it');
update public.moving_box set in_at = null, out_at = null;
update public.moving_box set in_at = pg_temp.at(-1, '15:00') + number * interval '1 minute';
select test.assert(
	pg_temp.numbers() -> 'first' = 'null' and pg_temp.numbers() -> 'minutes' = 'null'
		and pg_temp.numbers() -> 'last' ->> 'time' = '15:12',
	'ticked at the new home alone it is not known when they began');

-- Changed at the same address, and without the numbers.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4370a02"}', false);
select public.save_move_recap('00000000-0000-0000-0000-0000e4370b01',
	array[pg_temp.photo(1), pg_temp.photo(3)], pg_temp.photo(3), '', 'en', false);
select test.assert(
	(select token = :'recap' from public.move_recap)
		and public.shared_move_recap(:'recap') ->> 'cover' = pg_temp.photo(3)::text
		and public.shared_move_recap(:'recap') -> 'numbers' = 'null'
		and jsonb_array_length(public.shared_move_recap(:'recap') -> 'photos') = 2,
	'the other member changes it');
-- A photo that is removed, or taken back by who sent it, is gone from it at once.
delete from public.move_photo where id = pg_temp.photo(3);
select test.assert(
	jsonb_array_length(public.shared_move_recap(:'recap') -> 'photos') = 1,
	'a removed photo is gone from the recap');
select test.assert(
	not (public.export_my_data() -> 'move_plan' -> 0 -> 'move_recap' ? 'token')
		and public.export_my_data() -> 'move_plan' -> 0 -> 'move_recap' ->> 'language' = 'en',
	'it is in the download without its token');

-- Its end, thirty days more, and off.
reset role;
update public.move_recap set expires_at = now() - interval '1 minute';
select test.assert(public.shared_move_recap(:'recap') is null
		and not exists (select 1 from public.shared_recap_photo(:'recap', pg_temp.photo(1))),
	'what has ended shows neither the page nor its photos');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4370a03"}', false);
select test.assert_raises(
	$$select public.extend_move_recap('00000000-0000-0000-0000-0000e4370b01')$$,
	'not_found', 'another household cannot extend it');
delete from public.move_recap;
select test.assert((select count(*) = 0 from public.move_recap), 'nor see it');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4370a01"}', false);
select public.extend_move_recap('00000000-0000-0000-0000-0000e4370b01');
select test.assert(public.shared_move_recap(:'recap') is not null, 'a member extends it, and nobody else has removed it');
delete from public.move_recap;
reset role;
select test.assert(public.shared_move_recap(:'recap') is null
		and not exists (select 1 from public.shared_recap_photo(:'recap', pg_temp.photo(1))),
	'turned off it shows nothing');
select set_config('request.jwt.claims', '{}', false);
