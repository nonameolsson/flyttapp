-- Tests for what becomes of each piece of furniture (issue #358, spec 7.21, 7.19).
-- Ada has a household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000358a1', 'ada.choice@example.com'),
	('00000000-0000-0000-0000-0000000358a3', 'cleo.choice@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000358a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000358a1"}', false);
select public.create_household('Adas hushåll');
reset role;
insert into public.listing (id, household_id, address, type)
	select id::uuid,
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000358a1'),
		address, 'apartment'
	from (values
		('00000000-0000-0000-0000-0000003580b1', 'Påhittade gatan 1'),
		('00000000-0000-0000-0000-0000003580b2', 'Påhittade gatan 2'),
		('00000000-0000-0000-0000-0000003580b3', 'Påhittade gatan 3')
	) v (id, address);
set role authenticated;

-- Chosen before there is a plan: the lists get it with the plan.
insert into public.furniture (name, width_cm, depth_cm) values ('Soffa', 220, 95)
	returning id as sofa \gset
insert into public.furniture (name, width_cm, depth_cm, choice) values ('Skrivbord', 120, 70, 'buy')
	returning id as desk \gset
insert into public.furniture (name, width_cm, depth_cm) values ('Säng', 180, 200)
	returning id as bed \gset
select test.assert(
	(select coming and choice is null from public.furniture where id = :'sofa')
		and (select not coming from public.furniture where id = :'desk'),
	'not decided comes along, and what is not owned is not carried'
);
update public.furniture set choice = 'sell' where id = :'sofa';
select test.assert(
	(select not coming from public.furniture where id = :'sofa')
		and (select count(*) = 0 from public.move_item),
	'what is sold does not come along, and there is no list yet'
);
select public.create_move_plan('00000000-0000-0000-0000-0000003580b1', '2099-03-01', '[]') as plan \gset
select test.assert(
	(select string_agg(list || ' ' || name || ' ' || coalesce(how, '-'), ', ' order by list) =
		'buy Skrivbord -, part Soffa sell' from public.move_item where plan_id = :'plan'),
	'the plan has both on its lists'
);

-- From the furniture to the list.
update public.move_item set price = 800 where furniture_id = :'sofa';
update public.furniture set choice = 'give', name = 'Hörnsoffa' where id = :'sofa';
select test.assert(
	(select how = 'give' and name = 'Hörnsoffa' and price = 800
		from public.move_item where furniture_id = :'sofa'),
	'the choice and the name follow to the list, and what was written stays'
);
-- From the list to the furniture.
update public.move_item set how = 'throw', name = 'Annat' where furniture_id = :'sofa';
select test.assert(
	(select choice = 'throw' and name = 'Hörnsoffa' from public.furniture where id = :'sofa')
		and (select name = 'Hörnsoffa' from public.move_item where furniture_id = :'sofa'),
	'the choice follows back, and a piece has one name'
);
update public.move_item set how = null where furniture_id = :'sofa';
select test.assert(
	(select how = 'throw' from public.move_item where furniture_id = :'sofa'),
	'a piece on the list always has something that becomes of it'
);
update public.move_item set done_at = now() where furniture_id = :'sofa';
select test.assert(
	(select choice = 'throw' and not coming from public.furniture where id = :'sofa'),
	'gone is still not coming along'
);
update public.furniture set choice = 'bring' where id = :'sofa';
select test.assert(
	(select count(*) = 0 from public.move_item where name = 'Hörnsoffa')
		and (select coming from public.furniture where id = :'sofa'),
	'kept after all: off the list'
);
update public.furniture set choice = 'sell' where id = :'sofa';
delete from public.move_item where furniture_id = :'sofa';
select test.assert(
	(select choice is null and coming from public.furniture where id = :'sofa'),
	'taken off the list is not decided again'
);
update public.furniture set choice = 'sell' where id = :'sofa';
update public.move_item set done_at = now() where furniture_id = :'sofa';
delete from public.move_item where furniture_id = :'sofa';
select test.assert(
	(select choice = 'sell' and not coming from public.furniture where id = :'sofa'),
	'sold is still sold when the list is tidied'
);

-- Bought, in the list and among the furniture, and taken back.
update public.move_item set done_at = now() where furniture_id = :'desk';
select test.assert(
	(select choice = 'bring' and coming from public.furniture where id = :'desk'),
	'bought is ordinary furniture'
);
update public.move_item set done_at = null where furniture_id = :'desk';
select test.assert(
	(select choice = 'buy' and not coming from public.furniture where id = :'desk'),
	'not bought after all'
);
update public.furniture set choice = 'bring' where id = :'desk';
select test.assert(
	(select done_at is not null and done_by = '00000000-0000-0000-0000-0000000358a1'
		from public.move_item where furniture_id = :'desk'),
	'bought is ticked on the list'
);
update public.furniture set choice = 'sell' where id = :'desk';
select test.assert(
	(select string_agg(list || ' ' || (furniture_id is not null), ', ' order by list) =
		'buy false, part true' from public.move_item where name = 'Skrivbord'),
	'what was bought and then sold is two things'
);
update public.move_item set done_at = now(), sold_for = 300 where furniture_id = :'desk';
delete from public.furniture where id = :'desk';
select test.assert(
	(select count(*) = 2 and count(furniture_id) = 0 from public.move_item where name = 'Skrivbord'),
	'what was sold stays on the list without the piece'
);

-- A wanted piece goes from both places.
insert into public.furniture (name, width_cm, depth_cm, choice) values
	('Byrå', 80, 40, 'buy'), ('Pall', 30, 30, 'buy');
delete from public.move_item where name = 'Byrå';
delete from public.furniture where name = 'Pall';
select test.assert(
	(select count(*) = 0 from public.furniture where name in ('Byrå', 'Pall'))
		and (select count(*) = 0 from public.move_item where name in ('Byrå', 'Pall')),
	'a wanted piece goes from both places'
);

-- An app from before the choices only knows whether a piece comes along.
update public.furniture set choice = 'sell' where id = :'sofa';
update public.furniture set coming = true where id = :'sofa';
update public.furniture set coming = false where id = :'bed';
select test.assert(
	(select choice = 'bring' from public.furniture where id = :'sofa')
		and (select choice is null and not coming from public.furniture where id = :'bed'),
	'the older mark still works'
);

-- Another signed home: what is left to do moves along, and the choices stay.
update public.furniture set choice = 'sell' where id = :'bed';
select public.create_move_plan('00000000-0000-0000-0000-0000003580b2', '2099-05-01', '[]') as next \gset
select test.assert(
	(select plan_id = :'next' from public.move_item where furniture_id = :'bed')
		and (select choice = 'bring' from public.furniture where id = :'sofa')
		and (select count(*) = 2 from public.move_item where plan_id = :'plan' and name = 'Skrivbord'),
	'the next plan takes over what is left'
);
delete from public.move_plan where id = :'next';
select test.assert(
	(select choice = 'sell' from public.furniture where id = :'bed'), 'the choice outlives a plan'
);
-- After a move that is over, what came along is there to decide about again.
update public.move_plan set move_in_on = current_date - 30 where id = :'plan';
select public.create_move_plan('00000000-0000-0000-0000-0000003580b3', '2099-05-01', '[]') as later \gset
select test.assert(
	(select choice is null and coming from public.furniture where id = :'sofa')
		and (select plan_id = :'later' from public.move_item where furniture_id = :'bed'),
	'a new move asks again'
);

select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select bool_or(f ->> 'choice' = 'sell') from jsonb_array_elements((:'ada'::jsonb) -> 'furniture') f),
	'the export has the choices'
);
select test.assert_raises(
	'update public.furniture set choice = ''burn''', 'furniture_choice_check', 'only the choices there are'
);
select test.assert_raises(
	'update public.move_item set furniture_id = null', 'permission denied',
	'only the database ties a row to a piece'
);

-- Cleo sees and changes nothing of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000358a3"}', false);
update public.furniture set choice = 'throw';
delete from public.move_item;
reset role;
select test.assert(
	(select count(*) = 0 from public.furniture where id in (:'sofa', :'bed') and choice = 'throw')
		and (select count(*) = 1 from public.move_item where furniture_id = :'bed'),
	'another household changes nothing'
);

-- The household goes with all of it.
delete from public.household
	where id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000358a1');
select test.assert((select count(*) = 0 from public.furniture where id = :'bed'), 'all of it goes');
