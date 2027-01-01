-- Tests for corrected windows and doors and a mirrored floor plan (spec 7.21, issue #399). Bo and
-- Cim share a household, Dag has another. Made-up people and addresses.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e3990a01', 'bo.windows@example.com'),
	('00000000-0000-0000-0000-0000e3990a02', 'cim.windows@example.com'),
	('00000000-0000-0000-0000-0000e3990a03', 'dag.windows@example.com');
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3990a03"}', false);
select public.create_household('Dags hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3990a01"}', false);
select public.create_household('Bos hushåll');
select public.invite_household_member('cim.windows@example.com');
reset role;
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e3990b01',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e3990a01'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000e3990b03',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000e3990a03'),
		'Påhittade gatan 3', 'apartment');
insert into public.plan_reading (listing_id, plan_url, household_id, reading)
select id, 'p', household_id, '{"rooms": [{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}],
	"doors": [{"x": 0.1, "y": 0.2}, {"x": 0.5, "y": 0.2}, {"x": 0.3, "y": 0.5}],
	"windows": [{"x1": 0.2, "y1": 0.1, "x2": 0.3, "y2": 0.1}]}'
from public.listing where id = '00000000-0000-0000-0000-0000e3990b01';

set role anon;
select test.assert_raises('select * from public.plan_correction', 'permission denied', 'anon cannot read corrections');
select test.assert_raises(
	$$select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', '[]', null, null)$$,
	'permission denied', 'nor save them');
reset role;

-- Bo has measured two doors, and one of them is the front door.
set role authenticated;
insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm, ratio) values
	('00000000-0000-0000-0000-0000e3990b01', 'p', 0.1, 0.9, 0.5, 0.9, 400, 1);
insert into public.plan_door (listing_id, plan_url, x, y, width_cm, is_front) values
	('00000000-0000-0000-0000-0000e3990b01', 'p', 0.1, 0.2, 91, true),
	('00000000-0000-0000-0000-0000e3990b01', 'p', 0.5, 0.2, 73, false),
	('00000000-0000-0000-0000-0000e3990b01', 'p', 0.3, 0.5, 66, false);

-- Cim lets the first two change places, removes the third and adds one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3990a02"}', false);
select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', null,
	'[{"x": 0.5, "y": 0.2, "was_x": 0.1, "was_y": 0.2}, {"x": 0.1, "y": 0.2, "was_x": 0.5, "was_y": 0.2},
		{"x": 0.2, "y": 0.5, "width_cm": 80}]', null);
select test.assert(
	(select windows is null and doors = '[{"x": 0.5, "y": 0.2}, {"x": 0.1, "y": 0.2}, {"x": 0.2, "y": 0.5}]'
		and not mirrored from public.plan_correction),
	'the doors are saved as they are now, and the windows are still the AI''s');
select test.assert(
	(select width_cm = 91 and is_front and updated_by = '00000000-0000-0000-0000-0000e3990a01'
		from public.plan_door where x = 0.5),
	'a moved door keeps its width, who measured it and that it is the front one');
select test.assert(
	(select width_cm = 73 and not is_front from public.plan_door where x = 0.1), 'so does the other one');
select test.assert(
	(select count(*) = 3 and count(*) filter (where plan_url <> 'p') = 0
		and count(*) filter (where width_cm = 80 and x = 0.2 and updated_by = auth.uid()) = 1
		and count(*) filter (where x = 0.3) = 0 from public.plan_door),
	'what was said about a removed door is gone, and the new one has its width');

-- Windows and a moved balcony, without a word about the doors.
select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p',
	'[{"x1": 0.5, "y1": 0.3, "x2": 0.5, "y2": 0.4}]', null,
	'[{"name": "Köket", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}]');
select test.assert(
	(select jsonb_array_length(windows) = 1 and jsonb_array_length(doors) = 3 from public.plan_correction)
		and (select rooms #>> '{0,name}' = 'Köket' from public.plan_rooms)
		and (select count(*) = 3 from public.plan_door),
	'windows and rooms are saved together, and the doors stay');

-- A new reading changes nothing of it, and a removed window stays removed.
select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', '[]', null, null);
reset role;
update public.plan_reading set reading = reading || '{"windows": [{"x1": 0.2, "y1": 0.1, "x2": 0.3, "y2": 0.1}]}';
set role authenticated;
select test.assert((select windows = '[]' from public.plan_correction), 'no windows is an answer too');

-- A balcony outside the landlord's picture, with a window in its wall, its door and a chair on it.
select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p',
	'[{"x1": -0.3, "y1": 0.2, "x2": -0.3, "y2": 0.3}]',
	'[{"x": 0.5, "y": 0.2, "was_x": 0.5, "was_y": 0.2}, {"x": 0.1, "y": 0.2, "was_x": 0.1, "was_y": 0.2},
		{"x": -0.05, "y": 0.5, "was_x": 0.2, "was_y": 0.5}]',
	'[{"name": "Balkong", "x1": -0.3, "y1": 0.1, "x2": -0.05, "y2": 1.4}]');
insert into public.furniture (name, width_cm, depth_cm) values ('Solstol', 60, 60);
insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y)
select '00000000-0000-0000-0000-0000e3990b01', 'p', id, -0.2, 0.3 from public.furniture where name = 'Solstol';
insert into public.plan_measure (listing_id, plan_url, room, x, y, width_cm) values
	('00000000-0000-0000-0000-0000e3990b01', 'p', 'Balkong', -0.2, 0.3, 200);
select test.assert(
	(select rooms #>> '{0,x1}' = '-0.3' from public.plan_rooms)
		and (select width_cm = 80 from public.plan_door where x < 0)
		and (select count(*) = 1 from public.furniture_place where x < 0),
	'what is outside the picture is kept');
select test.assert_raises(
	$$update public.furniture_place set x = -0.6$$, 'furniture_place_x_check', 'but not far from it');
select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', '[]',
	'[{"x": 0.5, "y": 0.2, "was_x": 0.5, "was_y": 0.2}, {"x": 0.1, "y": 0.2, "was_x": 0.1, "was_y": 0.2},
		{"x": 0.2, "y": 0.5, "was_x": -0.05, "was_y": 0.5}]', null);

-- Mirrored, the way the app saves it.
insert into public.plan_correction (listing_id, plan_url, mirrored) values
	('00000000-0000-0000-0000-0000e3990b01', 'p', true)
on conflict (listing_id, plan_url) do update
	set listing_id = excluded.listing_id, plan_url = excluded.plan_url, mirrored = excluded.mirrored;
select test.assert(
	(select mirrored and windows = '[]' and jsonb_array_length(doors) = 3 from public.plan_correction),
	'mirroring changes nothing else');

reset role;
select test.assert(
	private.model_payload(household_id, id, 'p') @> '{"mirrored": true, "windows": [],
		"doors": [{"x": 0.5, "y": 0.2, "width_cm": 91}, {"x": 0.1, "y": 0.2, "width_cm": 73},
			{"x": 0.2, "y": 0.5, "width_cm": 80}]}',
	'a shared 3D view has what is corrected')
from public.listing where id = '00000000-0000-0000-0000-0000e3990b01';
set role authenticated;

select test.assert_raises(
	$$update public.plan_correction set windows = '[{"x1": 0, "y1": 0, "x2": 2, "y2": 0}]'$$,
	'plan_correction_windows_check', 'a window is on the drawing');
select test.assert_raises(
	$$update public.plan_correction set windows = '[{"x1": 0, "y1": 0, "x2": 1}]'$$,
	'plan_correction_windows_check', 'and has two ends');
select test.assert_raises(
	$$update public.plan_correction set doors = '[{"x": 0, "y": 0, "note": 1}]'$$,
	'plan_correction_doors_check', 'nothing else is kept about a door');
select test.assert_raises(
	$$update public.plan_correction set doors = '{}'$$, 'plan_correction_doors_check', 'doors are a list');
select test.assert_raises(
	$$update public.plan_correction set doors = (select jsonb_agg('{"x": 0, "y": 0}'::jsonb) from generate_series(1, 81))$$,
	'plan_correction_doors_check', 'of no more than 80');
select test.assert_raises(
	$$update public.plan_correction set household_id = null$$, 'permission denied', 'nobody moves it to another household');

-- Dag sees nothing of it and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3990a03"}', false);
select test.assert((select count(*) = 0 from public.plan_correction), 'another household sees no corrections');
update public.plan_correction set mirrored = false;
select test.assert_raises(
	$$select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', '[]', null, null)$$,
	'listing_not_in_household', 'nor can it save windows');
select test.assert_raises(
	$$select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', null,
		'[{"x": 0.9, "y": 0.2, "was_x": 0.5, "was_y": 0.2}]', null)$$,
	'listing_not_in_household', 'nor doors');
select test.assert_raises(
	$$select public.save_plan_openings('00000000-0000-0000-0000-0000e3990b01', 'p', null, null,
		'[{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}]')$$,
	'listing_not_in_household', 'nor rooms');
reset role;
select test.assert(
	(select mirrored and windows = '[]' from public.plan_correction)
		and (select count(*) = 3 from public.plan_door where listing_id = '00000000-0000-0000-0000-0000e3990b01'),
	'all of it is as it was');

-- Bo downloads it.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3990a01"}', false);
select test.assert(
	public.export_my_data()::jsonb #> '{listing,0,plan_correction,0}' @> '{"plan_url": "p", "mirrored": true, "windows": []}',
	'the download holds the corrections');
reset role;
