-- Tests for when a friend can stay and what is heavy (spec 7.19, issue #454). Lisa and Leo
-- share a household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4540a01', 'lisa.stay@example.com'),
	('00000000-0000-0000-0000-0000e4540a03', 'sam.stay@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4540c01', 'Lisahemmet'),
	('00000000-0000-0000-0000-0000e4540c02', 'Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4540c01'
	where id = '00000000-0000-0000-0000-0000e4540a01';
update public.profile set household_id = '00000000-0000-0000-0000-0000e4540c02'
	where id = '00000000-0000-0000-0000-0000e4540a03';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4540b01', '00000000-0000-0000-0000-0000e4540c01', 'Exempelgatan 1', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4540d01', '00000000-0000-0000-0000-0000e4540c01',
		'00000000-0000-0000-0000-0000e4540b01', current_date + 20);
insert into public.furniture (id, household_id, name, width_cm, depth_cm) values
	('00000000-0000-0000-0000-0000e4540f01', '00000000-0000-0000-0000-0000e4540c01', 'Soffa', 220, 95),
	('00000000-0000-0000-0000-0000e4540f02', '00000000-0000-0000-0000-0000e4540c01', 'Bokhylla', 80, 30),
	('00000000-0000-0000-0000-0000e4540f03', '00000000-0000-0000-0000-0000e4540c02', 'Sams piano', 150, 60);

create function pg_temp.as_user(p_last text) returns void language sql as $$
	select set_config('request.jwt.claims',
		case when p_last is null then '{}' else format('{"sub":"00000000-0000-0000-0000-0000e4540a0%s"}', p_last) end,
		false);
$$;
create function pg_temp.page(p_token text) returns jsonb language sql as $$
	select public.shared_helper_page(p_token, false) -> 'invite';
$$;
create function pg_temp.part(p_payload jsonb, p_kind text) returns jsonb language sql as $$
	select part from jsonb_array_elements(p_payload -> 'parts') part where part ->> 'kind' = p_kind;
$$;

select pg_temp.as_user('1');
set role authenticated;
insert into public.move_part (plan_id, kind, day, starts_at, ends_at, needed) values
	('00000000-0000-0000-0000-0000e4540d01', 'out', current_date + 20, '09:00', '15:00', 3);
insert into public.move_part (plan_id, kind, day) values
	('00000000-0000-0000-0000-0000e4540d01', 'clean', current_date + 22);
select id as out_id from public.move_part where kind = 'out' \gset
select id as clean_id from public.move_part where kind = 'clean' \gset
select public.open_move_invite('00000000-0000-0000-0000-0000e4540b01', 'sv');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4540d01' \gset

-- ---------------------------------------------------------------------------
-- What is heavy
-- ---------------------------------------------------------------------------

insert into public.move_heavy (plan_id, furniture_id) values
	('00000000-0000-0000-0000-0000e4540d01', '00000000-0000-0000-0000-0000e4540f01'),
	('00000000-0000-0000-0000-0000e4540d01', '00000000-0000-0000-0000-0000e4540f02');
insert into public.move_heavy (plan_id, name) values ('00000000-0000-0000-0000-0000e4540d01', ' Tvättmaskin ');
select test.assert_raises($$insert into public.move_heavy (plan_id, furniture_id) values
	('00000000-0000-0000-0000-0000e4540d01', '00000000-0000-0000-0000-0000e4540f01')$$, 'duplicate key', 'once each');
select test.assert_raises($$insert into public.move_heavy (plan_id, furniture_id) values
	('00000000-0000-0000-0000-0000e4540d01', '00000000-0000-0000-0000-0000e4540f03')$$, 'foreign key', 'only their own furniture');
select test.assert_raises($$insert into public.move_heavy (plan_id) values
	('00000000-0000-0000-0000-0000e4540d01')$$, 'check', 'something is heavy');
select test.assert_raises($$insert into public.move_heavy (plan_id, name) values
	('00000000-0000-0000-0000-0000e4540d01', '19900101-1234')$$, 'check', 'no personal identity number');
select test.assert_raises($$insert into public.move_heavy (plan_id, name)
	select '00000000-0000-0000-0000-0000e4540d01', 'Sak ' || n from generate_series(1, 10) n$$,
	'too_many_heavy', 'twelve at the most');
reset role;
select pg_temp.as_user('3');
set role authenticated;
select test.assert((select count(*) = 0 from public.move_heavy), 'another household sees none of it');
select test.assert_raises($$insert into public.move_heavy (plan_id, name) values
	('00000000-0000-0000-0000-0000e4540d01', 'Sten')$$, 'foreign key', 'nor adds to it');
delete from public.move_heavy;
reset role;
select test.assert((select count(*) = 3 from public.move_heavy), 'nor takes it away');

select pg_temp.as_user(null);
set role anon;
select test.assert_raises('select * from public.move_heavy', 'permission denied', 'a friend reads only the page');
select test.assert(pg_temp.page(:'token') -> 'heavy' = '["Bokhylla", "Soffa", "Tvättmaskin"]', 'which names them');
reset role;
update public.furniture set coming = false where name = 'Bokhylla';
update public.furniture set name = 'Hörnsoffa' where name = 'Soffa';
set role anon;
select test.assert(pg_temp.page(:'token') -> 'heavy' = '["Hörnsoffa", "Tvättmaskin"]', 'as they are now, and only what comes along');

-- ---------------------------------------------------------------------------
-- When a friend can
-- ---------------------------------------------------------------------------

create function pg_temp.answer(p_token text, p_guest integer, p_name text, p_parts uuid[], p_stays jsonb default null)
returns void language sql as $$
	select public.answer_move_invite(
		p_token, ('00000000-0000-4000-8000-' || lpad(p_guest::text, 12, '0'))::uuid, p_name, p_parts, false, null,
		false, p_stays);
$$;
create function pg_temp.mine(p_token text, p_guest integer) returns jsonb language sql as $$
	select public.my_move_answer(p_token, ('00000000-0000-4000-8000-' || lpad(p_guest::text, 12, '0'))::uuid);
$$;
-- The current app sends seven arguments.
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000000001', 'Kim', array[:'out_id']::uuid[], false, null, false);
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'out') @> '{"coming": 1, "stays": []}'
		and pg_temp.part(pg_temp.mine(:'token', 1), 'out') -> 'stay' = 'null',
	'who says nothing of the time is there for all of it');
select pg_temp.answer(:'token', 2, 'Bo', array[:'out_id', :'clean_id']::uuid[],
	jsonb_build_object(:'out_id', '{"from": "", "until": "12:00"}'::jsonb, :'clean_id', '{"from": "10:00", "until": null}'::jsonb));
select test.assert(
	pg_temp.part(pg_temp.page(:'token'), 'out') @> '{"coming": 2, "stays": [{"from": null, "until": "12:00"}]}'
		and pg_temp.part(pg_temp.mine(:'token', 2), 'out') -> 'stay' = '{"from": null, "until": "12:00"}'
		and pg_temp.part(pg_temp.mine(:'token', 2), 'clean') -> 'stay' = '{"from": "10:00", "until": null}',
	'part of the time, also of a part without one');
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000000002', 'Bo', array[:'out_id']::uuid[], false, null, false);
select test.assert(pg_temp.part(pg_temp.mine(:'token', 2), 'out') -> 'stay' = '{"from": null, "until": "12:00"}',
	'an app that does not ask changes nothing');
select test.assert_raises(format('select pg_temp.answer(%L, 2, ''Bo'', array[%L]::uuid[], %L)', :'token', :'out_id',
	jsonb_build_object(:'out_id', '{"until": "09:00"}'::jsonb)), 'invalid_stay', 'not before the part starts');
select test.assert_raises(format('select pg_temp.answer(%L, 2, ''Bo'', array[%L]::uuid[], %L)', :'token', :'out_id',
	jsonb_build_object(:'out_id', '{"from": "15:00"}'::jsonb)), 'invalid_stay', 'nor after it ends');
select test.assert_raises(format('select pg_temp.answer(%L, 2, ''Bo'', array[%L]::uuid[], %L)', :'token', :'out_id',
	jsonb_build_object(:'out_id', '{"from": "12:00", "until": "11:00"}'::jsonb)), 'invalid_stay', 'nor backwards');

-- While the times are hidden nothing tells what they are.
reset role;
update public.move_invite set show_times = 'never';
set role anon;
select test.assert(pg_temp.part(pg_temp.page(:'token'), 'out') @> '{"stays": []}', 'the hours hide with the times');
select pg_temp.answer(:'token', 2, 'Bo', array[:'out_id']::uuid[],
	jsonb_build_object(:'out_id', '{"until": "03:00"}'::jsonb));
select pg_temp.answer(:'token', 3, 'Mika', array[:'out_id']::uuid[],
	jsonb_build_object(:'out_id', '{"until": "03:00"}'::jsonb));
select test.assert(
	pg_temp.part(pg_temp.mine(:'token', 2), 'out') -> 'stay' = '{"from": null, "until": "12:00"}'
		and pg_temp.part(pg_temp.mine(:'token', 3), 'out') -> 'stay' = 'null',
	'a time is neither refused nor kept');
reset role;
update public.move_invite set show_times = 'now';
set role anon;
select pg_temp.answer(:'token', 2, 'Bo', array[:'out_id']::uuid[], '{}');
select test.assert(pg_temp.part(pg_temp.mine(:'token', 2), 'out') -> 'stay' = 'null', 'they can stay for all of it after all');
reset role;

-- The members write it down too.
select pg_temp.as_user('1');
set role authenticated;
select id as bo_id from public.move_helper where name = 'Bo' \gset
select public.save_move_helper('00000000-0000-0000-0000-0000e4540b01', :'bo_id', 'Bo', array[:'out_id']::uuid[], false, null);
select test.assert((select not corrected from public.move_helper where id = :'bo_id'), 'the same answer is no correction');
select public.save_move_helper('00000000-0000-0000-0000-0000e4540b01', :'bo_id', 'Bo', array[:'out_id']::uuid[], false, null,
	jsonb_build_object(:'out_id', '{"from": "10:00", "until": "14:00"}'::jsonb));
select test.assert((select corrected from public.move_helper where id = :'bo_id'), 'another time is');
select test.assert(
	(select stays_from = '10:00' and stays_until = '14:00' from public.move_helper_part where helper_id = :'bo_id'),
	'and it is saved');
select test.assert_raises(format('select public.save_move_helper(''00000000-0000-0000-0000-0000e4540b01'', %L, ''Bo'', array[%L]::uuid[], false, null, %L)',
	:'bo_id', :'out_id', jsonb_build_object(:'out_id', '{"from": "14:00", "until": "10:00"}'::jsonb)), 'check', 'never backwards');
select public.export_my_data() #> '{move_plan,0}' as exported \gset
select test.assert(
	jsonb_path_exists(:'exported'::jsonb, '$.move_heavy[*] ? (@.name == " Tvättmaskin ")')
		and jsonb_path_exists(:'exported'::jsonb, '$.move_helper[*].stays.* ? (@.until == "14:00")'),
	'the download holds both');
delete from public.move_heavy where name is not null;
select test.assert((select count(*) = 2 from public.move_heavy), 'a member takes one away');
reset role;

set role service_role;
select test.assert(
	jsonb_path_exists(public.pending_helper_answers(), '$[*].answers[*].parts[*] ? (@.starts_at == "09:00").stay ? (@.until == "14:00")'),
	'the notice knows the time');
reset role;
delete from public.furniture where name = 'Hörnsoffa';
select test.assert((select count(*) = 1 from public.move_heavy), 'furniture that is gone is not heavy');
