-- Tests for furniture on a floor plan (spec 7.21). Hal and Ida share a
-- household, Jon has another. Made-up people, homes and addresses.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000f0a01', 'hal.furniture@example.com'),
	('00000000-0000-0000-0000-0000000f0a02', 'ida.furniture@example.com'),
	('00000000-0000-0000-0000-0000000f0a03', 'jon.furniture@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0a03"}', false);
set role authenticated;
select public.create_household('Jons hushåll');
insert into public.furniture (name, width_cm, depth_cm) values ('Jons säng', 90, 200);
select id as jons_bed from public.furniture \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0a01"}', false);
select public.create_household('Hals hushåll');
select public.invite_household_member('ida.furniture@example.com');
reset role;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000f0b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000f0a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000000f0b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000f0a03'),
		'Annan gata 3', 'apartment');

set role anon;
select test.assert_raises('select * from public.furniture', 'permission denied', 'anon cannot read furniture');
select test.assert_raises('select * from public.plan_scale', 'permission denied', 'anon cannot read scales');
select test.assert_raises('select * from public.furniture_place', 'permission denied', 'anon cannot read places');
reset role;

-- Hal adds a sofa, sets the scale and places it.
set role authenticated;
insert into public.furniture (name, width_cm, depth_cm) values ('Soffa', 220, 95);
select test.assert(
	(select count(*) = 1 and bool_and(name = 'Soffa') from public.furniture),
	'a household sees only its own furniture'
);
select id as sofa from public.furniture \gset
insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm)
values ('00000000-0000-0000-0000-0000000f0b01', 'https://example.com/plan.gif', 0.1, 0.9, 0.6, 0.9, 500);
insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y)
values ('00000000-0000-0000-0000-0000000f0b01', 'https://example.com/plan.gif', :'sofa', 0.5, 0.5);

select test.assert_raises(
	$$insert into public.furniture (name, width_cm, depth_cm) values ('Skåp 19900101-1234', 60, 60)$$,
	'furniture_name_check', 'a personnummer in a name is refused'
);
select test.assert_raises(
	$$insert into public.furniture (name, width_cm, depth_cm) values ('Punkt', 0, 60)$$,
	'furniture_width_cm_check', 'a piece without width is refused'
);
select test.assert_raises(
	$$insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm)
		values ('00000000-0000-0000-0000-0000000f0b01', 'x', 0.5, 0.5, 0.5, 0.5, 500)$$,
	'plan_scale_check', 'a line without length is refused'
);
select test.assert_raises(
	$$insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm)
		values ('00000000-0000-0000-0000-0000000f0b03', 'x', 0, 0, 1, 1, 500)$$,
	'listing_not_in_household', 'another household''s home is refused'
);
select test.assert_raises(
	format($$insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y)
		values ('00000000-0000-0000-0000-0000000f0b01', 'x', %L, 0.5, 0.5)$$, :'jons_bed'),
	'furniture_not_in_household', 'another household''s furniture is refused'
);

-- Ida moves it, the way the app saves.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0a02"}', false);
insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y, turn)
values ('00000000-0000-0000-0000-0000000f0b01', 'https://example.com/plan.gif', :'sofa', 0.25, 0.5, 90)
on conflict (listing_id, plan_url, furniture_id) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url,
		furniture_id = excluded.furniture_id, x = excluded.x, y = excluded.y, turn = excluded.turn;
select test.assert(
	(select count(*) = 1 and bool_and(x = 0.25 and turn = 90) from public.furniture_place),
	'both members move the same piece'
);
insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm)
values ('00000000-0000-0000-0000-0000000f0b01', 'https://example.com/plan.gif', 0.1, 0.9, 0.6, 0.9, 400)
on conflict (listing_id, plan_url) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, ax = excluded.ax,
		ay = excluded.ay, bx = excluded.bx, "by" = excluded."by", length_cm = excluded.length_cm;
select test.assert((select length_cm = 400 from public.plan_scale), 'the scale can be corrected');
update public.plan_scale set north = 237;
select test.assert_raises('update public.plan_scale set north = 360', 'plan_scale_north_check', 'north is within a turn');
update public.plan_scale set length_cm = 400;
select test.assert((select north = 237 from public.plan_scale), 'north stays when the scale is corrected');

-- A piece that stays behind, and the drawing's shape (the feed's estimate).
select test.assert((select coming from public.furniture), 'a piece comes along unless a member says otherwise');
update public.furniture set coming = false;
update public.plan_scale set ratio = 1.5;
select test.assert_raises('update public.plan_scale set ratio = 0', 'plan_scale_ratio_check', 'a drawing has a shape');

select public.export_my_data()::jsonb as ida \gset
select test.assert(
	:'ida'::jsonb #>> '{furniture,0,coming}' = 'false'
		and :'ida'::jsonb #>> '{listing,0,plan_scale,0,ratio}' = '1.5',
	'the download says what comes along and the drawing''s shape'
);
select test.assert(
	:'ida'::jsonb #>> '{furniture,0,name}' = 'Soffa'
		and :'ida'::jsonb #>> '{listing,0,plan_scale,0,length_cm}' = '400'
		and :'ida'::jsonb #>> '{listing,0,furniture_place,0,turn}' = '90',
	'the download has the furniture, the scale and the places'
);

-- Jon sees and changes none of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0a03"}', false);
select test.assert(
	(select count(*) = 0 from public.furniture_place) and (select count(*) = 0 from public.plan_scale),
	'another household sees neither places nor scales'
);
update public.furniture set coming = true where id = :'sofa';
update public.plan_scale set ratio = 2;
update public.furniture set name = 'Tagen' where id = :'sofa';
delete from public.furniture where id = :'sofa';

-- Removing a piece takes it off every plan.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0a01"}', false);
select test.assert(
	(select name = 'Soffa' and not coming from public.furniture)
		and (select ratio = 1.5 from public.plan_scale), 'another household cannot change or remove furniture'
);
delete from public.furniture where id = :'sofa';
select test.assert((select count(*) = 0 from public.furniture_place), 'a removed piece leaves the plans');

insert into public.furniture (name, width_cm, depth_cm)
select 'Stol ' || n, 45, 45 from generate_series(1, 60) n;
select test.assert_raises(
	$$insert into public.furniture (name, width_cm, depth_cm) values ('En till', 45, 45)$$,
	'too_much_furniture', 'at most 60 pieces per household'
);
reset role;
