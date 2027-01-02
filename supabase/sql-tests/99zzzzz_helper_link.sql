-- Tests for the link for helpers (spec 7.19, issue #356). Lisa and Leo share a
-- household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e3560a01', 'lisa.helper@example.com'),
	('00000000-0000-0000-0000-0000e3560a02', 'leo.helper@example.com'),
	('00000000-0000-0000-0000-0000e3560a03', 'sam.helper@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e3560c01', 'Hemliga Lisahemmet'),
	('00000000-0000-0000-0000-0000e3560c02', 'Hemliga Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e3560c01', display_name = 'Hemliga Lisa'
	where id in ('00000000-0000-0000-0000-0000e3560a01', '00000000-0000-0000-0000-0000e3560a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e3560c02'
	where id = '00000000-0000-0000-0000-0000e3560a03';

insert into public.listing (id, household_id, title, description, address, area, type, rent_sek) values
	('00000000-0000-0000-0000-0000e3560b01', '00000000-0000-0000-0000-0000e3560c01',
		'Hemlig rubrik', 'Hemlig text', 'Hemliga gatan 1', 'Hemligstad', 'apartment', 98765),
	('00000000-0000-0000-0000-0000e3560b02', '00000000-0000-0000-0000-0000e3560c01',
		null, null, 'Hemliga gatan 2', 'Hemligstad', 'apartment', 5000),
	('00000000-0000-0000-0000-0000e3560b03', '00000000-0000-0000-0000-0000e3560c02',
		null, null, 'Hemliga gatan 3', 'Hemligstad', 'apartment', 5000);
insert into public.listing_source (listing_id, household_id, source, external_id, url, raw_payload) values
	('00000000-0000-0000-0000-0000e3560b01', '00000000-0000-0000-0000-0000e3560c01', 'qasa', 'h1',
		'https://qasa.example/hemlig',
		'{"floorPlans": ["https://img.example/hemlig-ritning.png", "https://img.example/hemlig-utan-rum.png"]}');
insert into public.listing_note (listing_id, household_id, author_id, body) values
	('00000000-0000-0000-0000-0000e3560b01', '00000000-0000-0000-0000-0000e3560c01',
		'00000000-0000-0000-0000-0000e3560a01', 'Hemlig anteckning');
-- With keys that the app does not write, which must not come along.
insert into public.plan_reading (listing_id, plan_url, household_id, reading) values
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png',
		'00000000-0000-0000-0000-0000e3560c01', '{
			"kind": "flat", "scale": null, "secret": "Hemlig",
			"rooms": [{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5, "secret": "Hemlig"}]
		}'),
	-- No longer in the ad.
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-gammal.png',
		'00000000-0000-0000-0000-0000e3560c01',
		'{"rooms": [{"name": "Hemligt rum", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}]}');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e3560d01', '00000000-0000-0000-0000-0000e3560c01',
		'00000000-0000-0000-0000-0000e3560b01', '2031-05-17'),
	('00000000-0000-0000-0000-0000e3560d03', '00000000-0000-0000-0000-0000e3560c02',
		'00000000-0000-0000-0000-0000e3560b03', '2031-05-17');
insert into public.move_task (plan_id, household_id, kind, title, note) values
	('00000000-0000-0000-0000-0000e3560d01', '00000000-0000-0000-0000-0000e3560c01', 'custom',
		'Hemlig uppgift', 'Hemlig notering');

set role anon;
select test.assert_raises('select * from public.helper_link', 'permission denied', 'anon cannot read links');
select test.assert_raises('select * from public.helper_link_view', 'permission denied', 'anon cannot read views');
select test.assert_raises('select * from public.moving_box', 'permission denied', 'anon cannot read boxes');
select test.assert_raises(
	$$select public.preview_helper_page('00000000-0000-0000-0000-0000e3560b01')$$,
	'permission denied', 'anon cannot preview');
select test.assert_raises(
	$$select public.create_helper_link('00000000-0000-0000-0000-0000e3560b01', current_date, 'sv')$$,
	'permission denied', 'anon cannot make a link');
select test.assert_raises(
	$$select public.extend_helper_link('00000000-0000-0000-0000-0000e3560b01', current_date)$$,
	'permission denied', 'anon cannot extend a link');
select test.assert_raises(
	$$select private.helper_payload('00000000-0000-0000-0000-0000e3560d01')$$,
	'permission denied', 'anon cannot ask for a move without a token');
reset role;

create function pg_temp.today() returns date language sql as $$
	select (now() at time zone 'Europe/Stockholm')::date;
$$;
create function pg_temp.link(
	p_listing text default 'b01', p_days integer default 7, p_language text default 'sv',
	p_label text default null
) returns uuid language sql as $$
	select public.create_helper_link(
		('00000000-0000-0000-0000-0000e3560' || p_listing)::uuid, pg_temp.today() + p_days, p_language, p_label
	);
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3560a01"}', false);
set role authenticated;
insert into public.moving_box (id, plan_id, number, room, contents, fragile, heavy, open_first) values
	('00000000-0000-0000-0000-0000e3560e01', '00000000-0000-0000-0000-0000e3560d01', 1, 'Kök', 'Hemliga koppar', true, false, true),
	('00000000-0000-0000-0000-0000e3560e02', '00000000-0000-0000-0000-0000e3560d01', 2, null, 'Hemliga böcker', false, true, false),
	('00000000-0000-0000-0000-0000e3560e03', '00000000-0000-0000-0000-0000e3560d01', 3, 'Hemlig vind', null, false, false, false);
-- The last box leaves that room, whose letter stays.
update public.moving_box set room = 'Kök ' where number = 3;
update public.moving_box set damage = 'Hemlig skada', out_at = now(), in_at = now() where number = 1;
update public.moving_room set tape = 'red' where name = 'Kök';
insert into public.moving_box_photo (id, box_id) values
	('00000000-0000-0000-0000-0000e3560f01', '00000000-0000-0000-0000-0000e3560e01');
insert into public.furniture (name, width_cm, depth_cm, coming) values
	('Matbord', 160, 90, true), ('Hemlig byrå', 80, 40, true), ('Hemlig soffa', 200, 90, false);
insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y, turn)
	select '00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png', id, 0.25, 0.25, 90
	from public.furniture where name in ('Matbord', 'Hemlig soffa');

insert into public.plan_door (listing_id, plan_url, x, y, width_cm, is_front) values
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png', 0.3, 0.1, 99, true),
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png', 0.5, 0.3, 80, false);

select test.assert_raises($$select pg_temp.link('b03')$$, 'not_found', 'not another household''s move');
select test.assert_raises($$select pg_temp.link('b02')$$, 'not_found', 'no link without a moving plan');
-- The move of 2031 lets a link last longer, but never more than a year (issue #452).
select test.assert_raises($$select pg_temp.link(p_days => 366)$$, 'invalid_helper_link', 'at most a year');
select test.assert_raises($$select pg_temp.link(p_days => -1)$$, 'invalid_helper_link', 'not a day that has passed');
select test.assert_raises($$select pg_temp.link(p_language => 'de')$$, 'invalid_helper_link', 'Swedish or English');
select test.assert_raises(
	$$insert into public.helper_link (household_id, plan_id, expires_at)
		values ('00000000-0000-0000-0000-0000e3560c01', '00000000-0000-0000-0000-0000e3560d01', now() + interval '1 year')$$,
	'permission denied', 'links are made by the function only');
select test.assert(
	public.preview_helper_page('00000000-0000-0000-0000-0000e3560b03') is null,
	'another household''s move cannot be previewed');

select test.assert_raises($$select pg_temp.link(p_label => repeat('x', 101))$$, 'invalid_helper_link', 'a short label');

select pg_temp.link(p_days => 30, p_language => 'en', p_label => ' Hemliga Kim ') as link_id \gset
select pg_temp.link(p_days => 0) as today_id \gset
select token from public.helper_link where id = :'link_id' \gset
select token as today_token from public.helper_link where id = :'today_id' \gset
select test.assert(
	(select (expires_at at time zone 'Europe/Stockholm') = pg_temp.today() + time '23:59:59'
		from public.helper_link where id = :'today_id'),
	'a link works through its last day');
select test.assert(
	(select array_agg(label order by label) = array['Hemliga Kim', null] from public.helper_link),
	'a label is trimmed and may be left out');

-- The move is put off.
select public.extend_helper_link(:'today_id', pg_temp.today() + 9);
select public.extend_helper_link(:'today_id', pg_temp.today() + 2);
select test.assert(
	(select (expires_at at time zone 'Europe/Stockholm') = pg_temp.today() + 9 + time '23:59:59'
		from public.helper_link where id = :'today_id'),
	'a link is extended, and never shortened');
select test.assert_raises(
	format('select public.extend_helper_link(%L, pg_temp.today() + 366)', :'today_id'),
	'invalid_helper_link', 'not past a year ahead');
select public.preview_helper_page('00000000-0000-0000-0000-0000e3560b01') as preview \gset
-- A member opening their own link is not counted.
select public.shared_helper_page(:'token');
select test.assert((select count(*) from public.helper_link_view) = 0, 'own views are not logged');
reset role;

set role anon;
select set_config('request.jwt.claims', '{}', false);
select public.shared_helper_page(:'token', false);
select public.shared_helper_page(:'token') as payload \gset
select test.assert(
	public.shared_helper_page(:'token', false, '00000000-0000-0000-0000-0000e3560b01') is not null
		and public.shared_helper_page(:'token', false, '00000000-0000-0000-0000-0000e3560b02') is null
		and public.shared_helper_page(:'token', false, '00000000-0000-0000-0000-0000e3560b03') is null,
	'a label from another home opens nothing');
reset role;
select test.assert((select count(*) from public.helper_link_view) = 1,
	'an outside view is logged, and a link preview''s is not');
select test.assert(
	position('emlig' in :'payload') = 0 and position('98765' in :'payload') = 0
		and position('http' in :'payload') = 0 and position('e3560' in :'payload') = 0
		and :'payload' !~ '[0-9]{4}-[0-9]{2}',
	'no contents, photo, damage, address, name, note, task, date, drawing, id or unplaced furniture');
select test.assert(
	:'payload'::jsonb = '{
		"language": "en",
		"invite": null,
		"invite_closed": false,
		"photos": false,
		"moved": false,
		"boxes": [
			{"number": 1, "room": "Kök", "fragile": true, "heavy": false},
			{"number": 2, "room": null, "fragile": false, "heavy": true},
			{"number": 3, "room": "Kök", "fragile": false, "heavy": false}
		],
		"rooms": [{"name": "Kök", "letter": "K", "tape": "red"}],
		"plans": [{
			"ratio": null,
			"front": {"x": 0.3, "y": 0.1},
			"mirrored": false,
			"rooms": [{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}],
			"furniture": [{"name": "Matbord", "x": 0.25, "y": 0.25}]
		}]
	}',
	'the page gets these fields and no others');
select test.assert(:'preview'::jsonb = :'payload'::jsonb - 'language' - 'invite' - 'invite_closed' - 'photos' - 'moved', 'the preview is what the link shows');

-- The link follows the boxes and the rooms.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3560a02"}', false);
set role authenticated;
insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm, ratio) values
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png', 0.25, 0.5, 0.75, 0.5, 500, 1.5);
insert into public.plan_rooms (listing_id, plan_url, rooms) values
	('00000000-0000-0000-0000-0000e3560b01', 'https://img.example/hemlig-ritning.png',
		'[{"name": "Matrum", "x1": 0.1, "y1": 0.1, "x2": 0.6, "y2": 0.5}]');
update public.moving_box set room = 'Matrum' where number = 2;
select test.assert(
	public.shared_helper_page(:'token') #>> '{plans,0,rooms,0,name}' = 'Matrum'
		and public.shared_helper_page(:'token') #>> '{plans,0,ratio}' = '1.5'
		and public.shared_helper_page(:'token') #>> '{boxes,1,room}' = 'Matrum',
	'a changed room shows');
reset role;

-- Another household sees nothing of it and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3560a03"}', false);
set role authenticated;
select test.assert((select count(*) from public.helper_link) = 0, 'other households see no links');
select test.assert((select count(*) from public.helper_link_view) = 0, 'nor their views');
select test.assert_raises(
	format('select public.extend_helper_link(%L, pg_temp.today() + 5)', :'today_id'),
	'not_found', 'nor can they extend them');
update public.helper_link set revoked_at = now();
delete from public.helper_link;
reset role;
select test.assert((select count(*) from public.helper_link where revoked_at is null) = 2,
	'another household cannot revoke or delete them');

-- Leo exports and revokes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3560a02"}', false);
set role authenticated;
select public.export_my_data() #> '{move_plan,0,helper_link}' as exported \gset
select test.assert(
	jsonb_array_length(:'exported'::jsonb) = 2
		and jsonb_array_length(:'exported'::jsonb -> 0 -> 'views')
			+ jsonb_array_length(:'exported'::jsonb -> 1 -> 'views') = 1
		and position(:'token' in :'exported') = 0,
	'the download holds the links and views without tokens');
update public.helper_link set revoked_at = now() where id = :'link_id';
select test.assert_raises(
	format('update public.helper_link set expires_at = now() where id = %L', :'link_id'),
	'permission denied', 'only revoking can be written');
update public.helper_link set revoked_at = null where id = :'link_id';
select test.assert_raises(
	format('select public.extend_helper_link(%L, pg_temp.today() + 5)', :'link_id'),
	'not_found', 'a revoked link is not extended');
select test.assert(public.shared_helper_page(:'token') is null, 'a revoked link shows nothing, for good');
reset role;

update public.helper_link set expires_at = now() - interval '1 second' where id = :'today_id';
select test.assert(public.shared_helper_page(:'today_token') is null, 'an expired link shows nothing');
select test.assert(public.shared_helper_page('nonsense') is null, 'nor does a made-up token');

delete from public.move_plan where id = '00000000-0000-0000-0000-0000e3560d01';
select test.assert((select count(*) from public.helper_link) = 0, 'a removed plan takes its links with it');
-- The box's photo went with it: later tests count the files to remove.
delete from public.viewing_photo_removal where path like '00000000-0000-0000-0000-0000e3560c01/%';
