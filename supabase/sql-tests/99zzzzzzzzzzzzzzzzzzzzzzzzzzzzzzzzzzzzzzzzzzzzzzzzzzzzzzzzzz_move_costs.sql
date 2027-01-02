-- Tests for what a move costs (spec 7.19, issue #425). Ada and Bo share a household and help
-- comes from Kim; Ulf has a household of his own. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4250a01', 'ada.costs@example.com'),
	('00000000-0000-0000-0000-0000e4250a02', 'bo.costs@example.com'),
	('00000000-0000-0000-0000-0000e4250a03', 'ulf.costs@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4250c01', 'Adahemmet'),
	('00000000-0000-0000-0000-0000e4250c02', 'Ulfhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4250c01'
	where id in ('00000000-0000-0000-0000-0000e4250a01', '00000000-0000-0000-0000-0000e4250a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4250c02'
	where id = '00000000-0000-0000-0000-0000e4250a03';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4250b01', '00000000-0000-0000-0000-0000e4250c01', 'Exempelgatan 7', 'apartment'),
	('00000000-0000-0000-0000-0000e4250b02', '00000000-0000-0000-0000-0000e4250c02', 'Exempelgatan 8', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01',
		'00000000-0000-0000-0000-0000e4250b01', (now() at time zone 'Europe/Stockholm')::date),
	('00000000-0000-0000-0000-0000e4250d02', '00000000-0000-0000-0000-0000e4250c02',
		'00000000-0000-0000-0000-0000e4250b02', (now() at time zone 'Europe/Stockholm')::date);
insert into public.move_helper (id, plan_id, household_id, name) values
	('00000000-0000-0000-0000-0000e4250e01', '00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01', 'Kim'),
	('00000000-0000-0000-0000-0000e4250e02', '00000000-0000-0000-0000-0000e4250d02', '00000000-0000-0000-0000-0000e4250c02', 'Vera');

create function pg_temp.as_member(p_who text) returns void language sql as $$
	select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000e4250a0%s"}', p_who), false);
$$;
create function pg_temp.c(n integer) returns uuid language sql immutable as $$
	select ('00000000-0000-4000-b000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.seen(p_id uuid) returns timestamptz language sql as $$
	select updated_at from public.move_cost where id = p_id;
$$;
-- A line of their own, paid by somebody.
create function pg_temp.pay(n integer, p_amount integer, p_payer text, p_id uuid default null, p_helper uuid default null, p_name text default null)
returns void language sql as $$
	select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'custom', p_id => pg_temp.c(n),
		p_name => 'Rad ' || n, p_paid_amount => p_amount, p_payer => p_payer, p_payer_id => p_id,
		p_payer_helper => p_helper, p_payer_name => p_name, p_seen => pg_temp.seen(pg_temp.c(n)));
$$;

-- Outside the household nobody gets near it.
set role anon;
select test.assert_raises('select * from public.move_cost', 'permission denied', 'anon cannot read costs');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'movers')$$,
	'permission denied', 'nor write one');
reset role;

set role authenticated;
select pg_temp.as_member('1');
select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'movers', p_amount => 3000);
select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'double_rent',
	p_home_of => '00000000-0000-0000-0000-0000e4250a01', p_old_rent => 9000);
select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'double_rent',
	p_home_of => '00000000-0000-0000-0000-0000e4250a02', p_old_rent => 7000);
select test.assert((select count(*) = 3 from public.move_cost), 'each old home has a line of its own');
select test.assert_raises(
	$$insert into public.move_cost (plan_id, household_id, kind) values ('00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01', 'cleaning')$$,
	'permission denied', 'a line is only saved through its function');
select test.assert_raises('update public.move_cost set amount = 1', 'permission denied', 'nor changed past it');
select test.assert_raises('select * from public.move_cost_notice', 'permission denied', 'nor who was told');
select test.assert_raises('select public.pending_cost_names()', 'permission denied', 'nor who is to be told');

-- Two members never write over each other unseen.
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'movers', p_amount => 1)$$,
	'cost_changed', 'a line that came meanwhile is not written over');
select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'movers', p_amount => 3500,
	p_seen => (select updated_at from public.move_cost where kind = 'movers'));
select test.assert((select amount = 3500 and count(*) over () = 1 from public.move_cost where kind = 'movers'),
	'the same line is changed, not added again');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'movers', p_amount => 4000, p_seen => now() - interval '1 hour')$$,
	'cost_changed', 'nor one that was changed meanwhile');

-- What does not belong is refused.
select test.assert_raises(
	$$select pg_temp.pay(90, 10, 'member', '00000000-0000-0000-0000-0000e4250a03')$$, 'invalid_cost', 'only a member pays as one');
select test.assert_raises($$select pg_temp.pay(90, 10, 'member')$$, 'invalid_cost', 'a member is somebody');
select test.assert_raises(
	$$select pg_temp.pay(90, 10, 'friend', null, '00000000-0000-0000-0000-0000e4250e02')$$, 'invalid_cost', 'a friend is one of this move');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'cleaning', p_payer => 'both')$$,
	'violates check constraint', 'nobody has paid what is not paid');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'custom', p_id => pg_temp.c(90), p_name => '19121212-1212')$$,
	'violates check constraint', 'no personal identity numbers');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b01', 'cleaning', p_amount => -1)$$,
	'violates check constraint', 'nor less than nothing');

-- Another household neither sees nor changes anything.
select pg_temp.pay(1, 300, 'member', '00000000-0000-0000-0000-0000e4250a01');
select pg_temp.as_member('3');
select test.assert((select count(*) = 0 from public.move_cost), 'another household sees no costs');
select test.assert_raises($$select pg_temp.pay(2, 1, 'both')$$, 'not_found', 'nor adds one');
select test.assert_raises(
	$$select public.save_move_cost('00000000-0000-0000-0000-0000e4250b02', 'custom', p_id => pg_temp.c(1), p_name => 'Ny', p_seen => null)$$,
	'not_found', 'nor takes over a line by its id');
select test.assert_raises(
	$$select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b02', array[pg_temp.c(1)], 300)$$, 'cost_changed', 'nor settles one');
select public.unsettle_move_costs('00000000-0000-0000-0000-0000e4250b02', array[pg_temp.c(1)], true);
select public.remove_move_cost('00000000-0000-0000-0000-0000e4250b02', pg_temp.c(1), now());

-- Settling: only what the member saw.
select pg_temp.as_member('2');
select test.assert((select count(*) = 4 from public.move_cost), 'the other member sees the same lines');
select pg_temp.pay(2, 100, 'member', '00000000-0000-0000-0000-0000e4250a02');
select test.assert_raises(
	$$select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(1), pg_temp.c(2)], 399)$$,
	'cost_changed', 'another sum than the one on the screen settles nothing');
select test.assert(
	public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(1), pg_temp.c(2)], 400) = 2, 'both are settled');
select test.assert_raises($$select pg_temp.pay(1, 200, 'member', '00000000-0000-0000-0000-0000e4250a01')$$,
	'cost_changed', 'what is settled stands');
select test.assert_raises(
	$$select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(1)], 300)$$, 'cost_changed', 'and is not settled twice');
select public.unsettle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(1)], false);
select pg_temp.pay(1, 200, 'member', '00000000-0000-0000-0000-0000e4250a01');
select test.assert((select paid_amount = 200 and settled_at is null from public.move_cost where id = pg_temp.c(1)),
	'until somebody takes it back');
select test.assert((select settled_at is null from public.move_cost where id = pg_temp.c(2)),
	'and what was settled with it is open again too');

-- A friend gets it back first, and then it is between the members.
select pg_temp.pay(3, 240, 'friend', null, '00000000-0000-0000-0000-0000e4250e01');
select test.assert_raises(
	$$select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], 240)$$, 'cost_changed', 'a friend is paid back by somebody');
select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], 240, '00000000-0000-0000-0000-0000e4250a02');
select test.assert((select repaid_at is not null and repaid_by = '00000000-0000-0000-0000-0000e4250a02' and settled_at is null
	from public.move_cost where id = pg_temp.c(3)), 'Bo has paid Kim, and Ada owes Bo half');
select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], 240);
select test.assert((select settled_at is not null from public.move_cost where id = pg_temp.c(3)), 'which is settled too');
select public.unsettle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], true);
select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], 240, 'both');
select test.assert((select settled_at is not null and repaid_by is null from public.move_cost where id = pg_temp.c(3)),
	'half each leaves nothing between them');
select public.unsettle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(3)], true);

-- A line of their own can be removed, by who has seen how it is.
select test.assert_raises(
	$$select public.remove_move_cost('00000000-0000-0000-0000-0000e4250b01', pg_temp.c(2), now() - interval '1 hour')$$,
	'cost_changed', 'not one that was changed meanwhile');
select public.unsettle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(2)], false);
select public.remove_move_cost('00000000-0000-0000-0000-0000e4250b01', pg_temp.c(2), pg_temp.seen(pg_temp.c(2)));
select test.assert(not exists (select 1 from public.move_cost where id = pg_temp.c(2)), 'removed');

-- The member's own data has it, without ids of others.
select test.assert(jsonb_path_exists(public.export_my_data(), '$.**.move_cost[*] ? (@.name == "Rad 3")'), 'it is in the export');
select pg_temp.pay(4, 90, 'friend', p_name => 'Robin');
reset role;

-- Friends never see the costs, and never that there are any.
update public.move_plan set new_address = null where id = '00000000-0000-0000-0000-0000e4250d01';
insert into public.helper_link (plan_id, household_id, token, expires_at)
	values ('00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01', repeat('c5', 32), now() + interval '5 days');
select test.assert(
	public.shared_helper_page(repeat('c5', 32)) is not null
		and public.shared_helper_page(repeat('c5', 32))::text !~ 'cost|paid|payer|amount|Rad 3',
	'nothing about costs is in the helpers'' page''s data');

-- Names go with the invite's: 14 days after the last day, or as long as the household chose.
create function pg_temp.told(p_days integer) returns jsonb language sql as $$
	select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(
		public.pending_cost_names(((now() at time zone 'Europe/Stockholm')::date + p_days + time '12:00') at time zone 'Europe/Stockholm')) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4250d01';
$$;
select test.assert(pg_temp.told(10) = '[]', 'not told long before');
select test.assert(jsonb_array_length(pg_temp.told(11)) = 2, 'both members are told three days before');
select test.assert(
	pg_temp.told(11) -> 0 -> 'friends' = '[{"name":"Kim","amount":240},{"name":"Robin","amount":90}]', 'with what the friends are owed');
insert into public.move_cost_notice (plan_id, user_id, day) values ('00000000-0000-0000-0000-0000e4250d01',
	'00000000-0000-0000-0000-0000e4250a01', (now() at time zone 'Europe/Stockholm')::date + 14);
select test.assert(jsonb_array_length(pg_temp.told(12)) = 1, 'once each');
select public.prune_move_helpers();
select test.assert((select payer_name = 'Robin' from public.move_cost where id = pg_temp.c(4)), 'kept until then');
update public.move_plan set move_in_on = (now() at time zone 'Europe/Stockholm')::date - 15
	where id = '00000000-0000-0000-0000-0000e4250d01';
select public.prune_move_helpers();
select test.assert(
	(select bool_and(payer = 'friend' and payer_helper is null and payer_name is null) from public.move_cost
		where id in (pg_temp.c(3), pg_temp.c(4))), 'then it is a friend, and the money is still owed');
select test.assert(pg_temp.told(0) = '[]', 'and there is no name left to tell of');

-- One friend who was both written in and has answered: what they paid for follows.
insert into public.move_helper (id, plan_id, household_id, name, guest_id) values
	('00000000-0000-0000-0000-0000e4250e03', '00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01', 'Kim', null),
	('00000000-0000-0000-0000-0000e4250e04', '00000000-0000-0000-0000-0000e4250d01', '00000000-0000-0000-0000-0000e4250c01', 'Kim', gen_random_uuid());
set role authenticated;
select pg_temp.as_member('1');
select pg_temp.pay(5, 50, 'friend', null, '00000000-0000-0000-0000-0000e4250e03');
select public.merge_move_helpers('00000000-0000-0000-0000-0000e4250e04', '00000000-0000-0000-0000-0000e4250e03');
select test.assert((select payer_helper = '00000000-0000-0000-0000-0000e4250e04' from public.move_cost where id = pg_temp.c(5)),
	'two that are the same friend keep what was paid');

-- The one who leaves takes their own old home's lines; the rest stays in the sum.
select pg_temp.pay(6, 70, 'member', '00000000-0000-0000-0000-0000e4250a02');
select public.settle_move_costs('00000000-0000-0000-0000-0000e4250b01', array[pg_temp.c(5)], 50, '00000000-0000-0000-0000-0000e4250a02');
reset role;
select private.detach_member('00000000-0000-0000-0000-0000e4250a02', '00000000-0000-0000-0000-0000e4250c01', 'left');
select test.assert(not exists (select 1 from public.move_cost where home_of = '00000000-0000-0000-0000-0000e4250a02'), 'their old home goes');
select test.assert((select paid_amount = 70 and payer is null from public.move_cost where id = pg_temp.c(6)), 'what they paid stays');
select test.assert((select settled_at is not null and repaid_by is null from public.move_cost where id = pg_temp.c(5)),
	'and the friend they paid is not owed again');

-- The plan takes its costs with it.
delete from public.move_plan where id = '00000000-0000-0000-0000-0000e4250d01';
select test.assert(not exists (select 1 from public.move_cost where household_id = '00000000-0000-0000-0000-0000e4250c01'), 'costs go with the plan');
