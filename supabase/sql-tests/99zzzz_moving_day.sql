-- Tests for moving day (issues #378 and #355, spec 7.19): the rooms' letters and
-- tape, and ticking off boxes and furniture. Ada and Bea share a household, Cleo
-- has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000037a1', 'ada.day@example.com'),
	('00000000-0000-0000-0000-0000000037a2', 'bea.day@example.com'),
	('00000000-0000-0000-0000-0000000037a3', 'cleo.day@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
insert into public.furniture (name, width_cm, depth_cm) values ('Cleos soffa', 200, 90);
select id as cleos from public.furniture \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a1"}', false);
select public.create_household('Adas hushåll');
insert into public.furniture (name, width_cm, depth_cm) values ('Soffa', 200, 90);
select id as sofa from public.furniture \gset
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000037a1')
	where id = '00000000-0000-0000-0000-0000000037a2';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000378a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000037a1'),
		'Påhittade gatan 1', 'apartment');

set role anon;
select test.assert_raises('select * from public.moving_room', 'permission denied', 'anon reads no rooms');
select test.assert_raises('select * from public.moving_piece', 'permission denied', 'nor furniture');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a1"}', false);
set role authenticated;
select public.create_move_plan('00000000-0000-0000-0000-0000000378a1', '2027-03-01', '[]') as plan \gset

-- Letters: the first of the name with its number, and one more when that is taken.
insert into public.moving_box (id, plan_id, number, room)
	select gen_random_uuid(), :'plan', n, room from (values
		(1, 'Kök'), (2, 'Sovrum 1'), (3, 'Sovrum 2'), (4, 'Kontor'), (5, ' kök '), (6, null),
		(7, 'Kök 2'), (8, 'Åsas rum'), (9, '3'), (10, 'K'), (11, 'Källare'), (12, 'Kt')
	) v (n, room);
select test.assert(
	(select string_agg(name || '=' || letter, ',' order by created_at, name collate "C") is not null
			and count(*) = 10
			and bool_and(letter = case name
				when 'Kök' then 'K' when 'Sovrum 1' then 'S1' when 'Sovrum 2' then 'S2'
				when 'Kontor' then 'KO' when 'Kök 2' then 'K2' when 'Åsas rum' then 'Å'
				when '3' then 'R3' when 'K' then 'K3' when 'Källare' then 'KÄ' when 'Kt' then 'KT' end)
		from public.moving_room where plan_id = :'plan'),
	'each room gets a letter of its own, and the same room written twice only one'
);
-- A room that no box goes to any more keeps its letter for a label already printed.
update public.moving_box set room = 'Klädkammare' where number = 1;
update public.moving_box set room = 'Kök' where number = 5;
delete from public.moving_box where number = 4;
select test.assert(
	(select letter = 'K' from public.moving_room where name = 'Kök')
		and (select letter = 'KO' from public.moving_room where name = 'Kontor')
		and (select letter = 'KL' from public.moving_room where name = 'Klädkammare'),
	'a letter stays'
);
update public.moving_room set tape = 'red' where name = 'Kök';
select test.assert_raises(
	$$update public.moving_room set letter = 'X' where name = 'Kök'$$, 'permission denied', 'nobody changes a letter'
);
select test.assert_raises(
	$$update public.moving_room set tape = 'plaid'$$, 'moving_room_tape_check', 'only tapes there are words for'
);
select test.assert_raises(
	format('insert into public.moving_room (plan_id, name, letter) values (%L, ''Bad'', ''B'')', :'plan'),
	'permission denied', 'rooms come from the boxes'
);

-- Ticks: a box out of the old home, then into the new.
update public.moving_box set contents = 'Muggar' where number = 2;
select updated_at as changed from public.moving_box where number = 2 \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a2"}', false);
update public.moving_box set out_at = '2026-12-01 10:00Z' where number = 2;
select test.assert(
	(select out_at = '2026-12-01 10:00Z' and out_by = auth.uid() and in_at is null
			and updated_by <> auth.uid() and updated_at = :'changed'
		from public.moving_box where number = 2),
	'a tick has its time and who made it, and is no change to the box'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a1"}', false);
update public.moving_box set out_at = '2026-12-01 11:00Z' where number = 2;
select test.assert(
	(select out_at = '2026-12-01 10:00Z' and out_by <> auth.uid() from public.moving_box where number = 2),
	'the first tick counts'
);
update public.moving_box set in_at = '2999-01-01' where number = 3;
select test.assert(
	(select in_at <= now() and out_at = in_at and out_by = auth.uid() and in_by = auth.uid()
		from public.moving_box where number = 3),
	'a box in the new home has left the old one, and never tomorrow'
);
update public.moving_box set in_at = null where number = 3;
select test.assert(
	(select num_nulls(out_at, out_by, in_at, in_by) = 4 from public.moving_box where number = 3),
	'taking that back takes both back'
);
update public.moving_box set in_at = '2026-12-01 12:00Z' where number = 2;
update public.moving_box set in_at = null where number = 2;
select test.assert(
	(select out_at = '2026-12-01 10:00Z' and in_at is null and in_by is null from public.moving_box where number = 2),
	'but not a tick of its own from the old home'
);
update public.moving_box set in_at = '2026-12-01 12:00Z' where number = 2;
update public.moving_box set out_at = null where number = 2;
select test.assert(
	(select num_nulls(out_at, out_by, in_at, in_by) = 4 from public.moving_box where number = 2),
	'a box still in the old home is not in the new'
);
select test.assert_raises(
	'update public.moving_box set out_by = auth.uid()', 'permission denied', 'who ticked is not chosen'
);
update public.moving_box set out_at = now() where number = 2;

-- Furniture, only the household's own.
insert into public.moving_piece (plan_id, furniture_id) values (:'plan', :'sofa');
update public.moving_piece set in_at = now() where furniture_id = :'sofa';
select test.assert(
	(select out_at = in_at and in_by = auth.uid() from public.moving_piece), 'furniture is ticked the same way'
);
select test.assert_raises(
	format('insert into public.moving_piece (plan_id, furniture_id) values (%L, %L)', :'plan', :'cleos'),
	'furniture_gone', 'not another household''s sofa'
);

-- Cleo sees and changes none of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a3"}', false);
select test.assert(
	(select count(*) = 0 from public.moving_room) and (select count(*) = 0 from public.moving_piece),
	'another household sees neither rooms nor ticks'
);
select test.assert_raises(
	format('insert into public.moving_piece (plan_id, furniture_id) values (%L, %L)', :'plan', :'cleos'),
	'foreign key', 'nor ticks in the plan'
);
update public.moving_room set tape = 'blue';
update public.moving_piece set in_at = null;
update public.moving_box set out_at = null;
reset role;
select test.assert(
	(select tape = 'red' from public.moving_room where plan_id = :'plan' and name = 'Kök')
		and (select in_at is not null from public.moving_piece where plan_id = :'plan')
		and (select out_at is not null from public.moving_box where plan_id = :'plan' and number = 2),
	'nor changes them'
);

-- The export has them, and a deleted account leaves the tick without a name.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a2"}', false);
set role authenticated;
select public.export_my_data()::jsonb as bea \gset
select test.assert(
	(select jsonb_array_length(p -> 'moving_room') = 11
			and p #>> '{moving_piece,0,in_by}' = 'other member'
			and p #>> '{moving_box,1,out_by}' = 'other member'
		from jsonb_array_elements((:'bea'::jsonb) -> 'move_plan') p),
	'the export has the rooms and the ticks'
);
reset role;
select set_config('request.jwt.claims', '', false);
update public.moving_box set out_by = null where number = 2 and plan_id = :'plan';
select test.assert(
	(select out_at is not null from public.moving_box where number = 2 and plan_id = :'plan'),
	'the tick stays when its member is gone'
);

-- The plan takes rooms and ticks with it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000037a1"}', false);
delete from public.move_plan where id = :'plan';
reset role;
select test.assert(
	(select count(*) = 0 from public.moving_room where plan_id = :'plan')
		and (select count(*) = 0 from public.moving_piece where plan_id = :'plan'),
	'the plan takes them with it'
);
