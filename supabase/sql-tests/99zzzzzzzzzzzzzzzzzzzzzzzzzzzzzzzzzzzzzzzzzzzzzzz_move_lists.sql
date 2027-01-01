-- Tests for the shared lists for a move (issue #394, spec 7.19). Ada and Bea
-- share a household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000039a1', 'ada.lists@example.com'),
	('00000000-0000-0000-0000-0000000039a2', 'bea.lists@example.com'),
	('00000000-0000-0000-0000-0000000039a3', 'cleo.lists@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);
select public.create_household('Adas hushåll');
reset role;
update public.profile
	set household_id = (select household_id from public.profile where id = '00000000-0000-0000-0000-0000000039a1')
	where id = '00000000-0000-0000-0000-0000000039a2';

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000394a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000039a1'),
		'Påhittade gatan 1', 'apartment');

set role anon;
select test.assert_raises(
	'select * from public.move_item', 'permission denied', 'anon cannot read the lists'
);
reset role;

-- Ada adds one thing to each list.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);
set role authenticated;
select public.create_move_plan(
	'00000000-0000-0000-0000-0000000394a1', '2027-03-01', '[]'
) as plan \gset
insert into public.move_item (id, plan_id, list, name) values
	('00000000-0000-0000-0000-00000394b001', :'plan', 'buy', 'Duschdraperi');
insert into public.move_item (id, plan_id, list, name, price, how, assignee_id) values
	('00000000-0000-0000-0000-00000394b002', :'plan', 'part', 'Bokhylla', 400, 'sell',
		'00000000-0000-0000-0000-0000000039a2');
insert into public.move_item (id, plan_id, list, name) values
	('00000000-0000-0000-0000-00000394b001', :'plan', 'buy', 'Duschdraperi')
	on conflict (id) do nothing;
select test.assert(
	(select count(*) = 2 from public.move_item), 'a thing sent twice is one thing'
);

-- Who needs the new address is a list too (issue #395).
insert into public.move_item (id, plan_id, list, name, assignee_id) values
	('00000000-0000-0000-0000-00000394b003', :'plan', 'tell', 'Arbetsgivare',
		'00000000-0000-0000-0000-0000000039a2');
select test.assert(
	(select count(*) = 1 from public.move_item
		where list = 'tell' and assignee_id = '00000000-0000-0000-0000-0000000039a2'),
	'whose employer it is'
);
select test.assert_raises(
	'update public.move_item set name = ''Kundnummer 19900101-1234'' where list = ''tell''',
	'move_item_name_check', 'no personal identity number among those to tell'
);
delete from public.move_item where list = 'tell';
select test.assert_raises(
	format('insert into public.move_item (id, plan_id, list, name) values (gen_random_uuid(), %L, ''other'', ''Något'')', :'plan'),
	'move_item_list_check', 'no other list'
);

-- What is not saved.
select test.assert_raises(
	format('insert into public.move_item (id, plan_id, list, name) values (gen_random_uuid(), %L, ''buy'', %L)', :'plan', '19900101-1234'),
	'move_item_name_check', 'no personal identity number in a name'
);
select test.assert_raises(
	'update public.move_item set note = ''Hämtas av 900101-1234''',
	'move_item_note_check', 'nor in a note'
);
select test.assert_raises(
	'update public.move_item set room = ''900101-1234''',
	'move_item_room_check', 'nor in a room'
);
select test.assert_raises(
	'update public.move_item set link = ''https://example.com/900101-1234''',
	'move_item_link_check', 'nor in a link'
);
select test.assert_raises(
	'update public.move_item set link = ''javascript:alert(1)''',
	'move_item_link_check', 'a link leads to a website'
);
select test.assert_raises(
	'update public.move_item set assignee_id = ''00000000-0000-0000-0000-0000000039a3''',
	'move_member_not_in_household', 'only a member of the household does it'
);
select test.assert_raises(
	'update public.move_item set done_by = auth.uid()', 'permission denied', 'the database says who ticked'
);

-- Both tick the same thing: the first one counts.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a2"}', false);
update public.move_item set done_at = now() + interval '1 day' where name = 'Duschdraperi';
select test.assert(
	(select done_at = now() or done_at <= clock_timestamp() from public.move_item where name = 'Duschdraperi'),
	'no tick is from the future'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);
update public.move_item set done_at = now() - interval '1 day' where name = 'Duschdraperi';
select test.assert(
	(select done_by = '00000000-0000-0000-0000-0000000039a2' and done_at > now() - interval '1 hour'
		from public.move_item where name = 'Duschdraperi'),
	'a second tick changes nothing'
);
update public.move_item set done_at = null where name = 'Duschdraperi';
select test.assert(
	(select done_at is null and done_by is null from public.move_item where name = 'Duschdraperi'),
	'a tick can be taken back'
);
update public.move_item set done_at = now(), sold_for = 350 where name = 'Bokhylla';

-- Another household sees and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a3"}', false);
select test.assert((select count(*) = 0 from public.move_item), 'Cleo sees none of it');
with changed as (update public.move_item set name = 'Mitt' returning 1)
select test.assert((select count(*) = 0 from changed), 'and changes none of it');
with gone as (delete from public.move_item returning 1)
select test.assert((select count(*) = 0 from gone), 'nor removes any');
select test.assert_raises(
	format('insert into public.move_item (id, plan_id, list, name) values (gen_random_uuid(), %L, ''buy'', ''Lampa'')', :'plan'),
	'move_item_plan_id_household_id_fkey', 'nor adds to somebody else''s plan'
);

-- At most 200.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);
insert into public.move_item (id, plan_id, list, name)
	select gen_random_uuid(), :'plan', 'buy', 'Sak ' || n from generate_series(1, 198) n;
select test.assert_raises(
	format('insert into public.move_item (id, plan_id, list, name) values (gen_random_uuid(), %L, ''buy'', ''En till'')', :'plan'),
	'too_many_items', 'a plan has room for 200 things'
);
delete from public.move_item where name like 'Sak %';

-- The new address in full is both members', and nobody else's (issue #395).
update public.move_plan set new_address = 'Storgatan 1, 123 45 Byen' where id = :'plan';
select test.assert_raises(
	'update public.move_plan set new_address = '' ''', 'move_plan_new_address_check', 'not an empty one'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a2"}', false);
select test.assert(
	(select new_address = 'Storgatan 1, 123 45 Byen' from public.move_plan where id = :'plan'),
	'Bea sees the address'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a3"}', false);
with changed as (update public.move_plan set new_address = 'Mitt' where id = :'plan' returning 1)
select test.assert((select count(*) = 0 from changed), 'Cleo changes no address');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);

select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select p ->> 'new_address' = 'Storgatan 1, 123 45 Byen'
		from jsonb_array_elements((:'ada'::jsonb) -> 'move_plan') p),
	'the export has the address'
);
select test.assert(
	(select jsonb_array_length(p -> 'move_item') = 2
			and p #>> '{move_item,1,name}' = 'Bokhylla'
			and p #>> '{move_item,1,assignee_id}' = 'other member'
		from jsonb_array_elements((:'ada'::jsonb) -> 'move_plan') p),
	'the export lists the things'
);

-- Bea leaves: what she was to do is nobody's, and the things stay.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a2"}', false);
select public.leave_household();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000039a1"}', false);
select test.assert(
	(select count(*) = 2 and count(assignee_id) = 0 from public.move_item),
	'the lists stay when a member leaves'
);

-- The lists go with the plan.
delete from public.move_plan where id = :'plan';
reset role;
select test.assert(
	(select count(*) = 0 from public.move_item where plan_id = :'plan'), 'no plan, no lists'
);
