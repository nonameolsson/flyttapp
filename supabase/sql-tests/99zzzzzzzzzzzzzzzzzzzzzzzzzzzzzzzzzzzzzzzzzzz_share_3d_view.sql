-- Tests for a home in 3D shared by link (spec 7.21, issue #350). Lisa and Leo
-- share a household, Sam has another. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e3500a01', 'lisa.model@example.com'),
	('00000000-0000-0000-0000-0000e3500a02', 'leo.model@example.com'),
	('00000000-0000-0000-0000-0000e3500a03', 'sam.model@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e3500c01', 'Hemliga Lisahemmet'),
	('00000000-0000-0000-0000-0000e3500c02', 'Hemliga Samhemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e3500c01', display_name = 'Hemliga Lisa'
	where id in ('00000000-0000-0000-0000-0000e3500a01', '00000000-0000-0000-0000-0000e3500a02');
update public.profile set household_id = '00000000-0000-0000-0000-0000e3500c02'
	where id = '00000000-0000-0000-0000-0000e3500a03';

insert into public.listing (id, household_id, title, description, address, area, type, rent_sek, lat, lng) values
	('00000000-0000-0000-0000-0000e3500b01', '00000000-0000-0000-0000-0000e3500c01',
		'Hemlig rubrik', 'Hemlig text', 'Hemliga gatan 1', 'Hemligstad', 'apartment', 98765, 55.5, 14.3),
	('00000000-0000-0000-0000-0000e3500b03', '00000000-0000-0000-0000-0000e3500c02',
		null, null, 'Hemliga gatan 3', 'Hemligstad', 'apartment', 5000, null, null);
insert into public.listing_source (listing_id, household_id, source, external_id, url) values
	('00000000-0000-0000-0000-0000e3500b01', '00000000-0000-0000-0000-0000e3500c01',
		'facebook', 'f1', 'https://facebook.example/model'),
	('00000000-0000-0000-0000-0000e3500b01', '00000000-0000-0000-0000-0000e3500c01',
		'qasa', 'q1', 'https://qasa.example/model');
insert into public.listing_image (listing_id, household_id, url, position) values
	('00000000-0000-0000-0000-0000e3500b01', '00000000-0000-0000-0000-0000e3500c01',
		'https://img.example/hemlig.jpg', 0);
insert into public.listing_note (listing_id, household_id, author_id, body) values
	('00000000-0000-0000-0000-0000e3500b01', '00000000-0000-0000-0000-0000e3500c01',
		'00000000-0000-0000-0000-0000e3500a01', 'Hemlig anteckning');
-- With keys that the app does not write, which must not come along.
insert into public.plan_reading (listing_id, plan_url, household_id, reading) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png',
		'00000000-0000-0000-0000-0000e3500c01', '{
			"kind": "flat", "scale": null, "north": 90, "secret": "Hemlig",
			"rooms": [{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5, "secret": "Hemlig"}],
			"doors": [{"x": 0.5, "y": 0.3, "secret": "Hemlig"}],
			"furniture": [{"name": "Hemlig", "x1": 0.1, "y1": 0.1, "x2": 0.2, "y2": 0.2}],
			"wardrobes": null,
			"windows": [{"x1": 0.1, "y1": 0.2, "x2": 0.1, "y2": 0.4}]
		}');
insert into public.plan_materials_reading (listing_id, plan_url, household_id, photos_hash, materials) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png',
		'00000000-0000-0000-0000-0000e3500c01', repeat('a', 32),
		'{"rooms": [{"x": 0.3, "y": 0.3, "floor": {"kind": "wood", "colour": "#c9a273"}, "wall": null}], "kitchen": null}');

set role anon;
select test.assert_raises('select * from public.model_link', 'permission denied', 'anon cannot read links');
select test.assert_raises('select * from public.model_link_view', 'permission denied', 'anon cannot read views');
select test.assert_raises(
	$$select public.preview_model('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png')$$,
	'permission denied', 'anon cannot preview');
select test.assert_raises(
	$$select public.create_model_link('00000000-0000-0000-0000-0000e3500b01', 'p', 1.4, 'x', null, 14, 'sv', false)$$,
	'permission denied', 'anon cannot make a link');
select test.assert_raises(
	$$select private.model_payload('00000000-0000-0000-0000-0000e3500c01', '00000000-0000-0000-0000-0000e3500b01', 'p')$$,
	'permission denied', 'anon cannot ask for a home without a token');
reset role;

create function pg_temp.link(
	p_listing text default 'b01', p_ratio double precision default 1.4, p_name text default 'Vårt hem',
	p_days integer default 14, p_language text default 'sv', p_ad boolean default false,
	p_greeting text default ' '
) returns uuid language sql as $$
	select public.create_model_link(
		('00000000-0000-0000-0000-0000e3500' || p_listing)::uuid,
		'https://img.example/hemlig-ritning.png', p_ratio, p_name, p_greeting, p_days, p_language, p_ad
	);
$$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3500a01"}', false);
set role authenticated;
select test.assert_raises($$select pg_temp.link()$$, 'not_found', 'no link before the scale is known');
insert into public.plan_scale (listing_id, plan_url, ax, ay, bx, "by", length_cm) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png', 0.25, 0.5, 0.75, 0.5, 500);
insert into public.furniture (name, width_cm, depth_cm) values ('Soffa', 200, 90), ('Hemlig byrå', 80, 40);
insert into public.furniture_place (listing_id, plan_url, furniture_id, x, y, turn)
	select '00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png', id, 0.25, 0.25, 90
	from public.furniture where name = 'Soffa';
select test.assert_raises($$select pg_temp.link('b03')$$, 'not_found', 'not another household''s home');
select test.assert_raises($$select pg_temp.link(p_days => 91)$$, 'invalid_model_link', 'at most 90 days');
select test.assert_raises($$select pg_temp.link(p_days => 0)$$, 'invalid_model_link', 'at least one day');
select test.assert_raises($$select pg_temp.link(p_name => ' ')$$, 'invalid_model_link', 'a title is required');
select test.assert_raises($$select pg_temp.link(p_greeting => repeat('a', 1001))$$, 'invalid_model_link', 'a short greeting');
select test.assert_raises($$select pg_temp.link(p_ratio => 'NaN')$$, 'invalid_model_link', 'a shape is a number');
select test.assert_raises($$select pg_temp.link(p_language => 'de')$$, 'invalid_model_link', 'Swedish or English');
select test.assert_raises(
	$$insert into public.model_link (household_id, listing_id, plan_url, ratio, name, expires_at)
		values ('00000000-0000-0000-0000-0000e3500c01', '00000000-0000-0000-0000-0000e3500b01', 'p', 1, 'x', now())$$,
	'permission denied', 'links are made by the function only');

select test.assert(
	public.preview_model('00000000-0000-0000-0000-0000e3500b03', 'https://img.example/hemlig-ritning.png') is null,
	'another household''s home cannot be previewed');
select public.preview_model(
	'00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png'
) as preview \gset
select pg_temp.link() as link_id \gset
select pg_temp.link(p_ad => true, p_greeting => ' Titta in! ') as ad_id \gset
select token from public.model_link where id = :'link_id' \gset
select token as ad_token from public.model_link where id = :'ad_id' \gset
-- A member opening their own link is not counted.
select public.shared_model(:'token');
select test.assert((select count(*) from public.model_link_view) = 0, 'own views are not logged');
reset role;

set role anon;
select set_config('request.jwt.claims', '{}', false);
select public.shared_model(:'token', false);
select public.shared_model(:'token') as payload \gset
select public.shared_model(:'ad_token', false) as with_ad \gset
reset role;
select test.assert((select count(*) from public.model_link_view) = 1,
	'an outside view is logged, and a link preview''s is not');
select test.assert(
	position('emlig' in :'payload') = 0 and position('98765' in :'payload') = 0
		and position('http' in :'payload') = 0 and position('e3500' in :'payload') = 0,
	'no address, rent, text, note, name, photo, drawing, id or unplaced furniture');
select test.assert(
	(select array_agg(k order by k) from jsonb_object_keys(:'payload'::jsonb) k)
		= array['ad', 'expires_at', 'greeting', 'language', 'model', 'name', 'ratio'],
	'only the named fields');
select test.assert(
	(select array_agg(k order by k) from jsonb_object_keys(:'payload'::jsonb -> 'model') k)
		= array['doors', 'furniture', 'materials', 'materials_read', 'measures', 'mirrored', 'rooms', 'scale', 'wardrobes', 'windows'],
	'only the named fields of the home');
select test.assert(
	:'payload'::jsonb -> 'model' -> 'rooms' = '[{"name": "Kök", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.5}]'
		and :'payload'::jsonb -> 'model' -> 'wardrobes' = '[]'
		and :'payload'::jsonb -> 'model' -> 'furniture'
			= '[{"name": "Soffa", "width_cm": 200, "depth_cm": 90, "x": 0.25, "y": 0.25, "turn": 90}]'
		and :'payload'::jsonb #>> '{model,materials_read,rooms,0,floor,kind}' = 'wood',
	'the rooms, the furniture that is placed and the materials are there');
select test.assert(:'payload'::jsonb ->> 'ad' is null, 'no ad unless it was chosen');
select test.assert(:'with_ad'::jsonb ->> 'ad' = 'https://qasa.example/model', 'the ad when it was');
select test.assert(
	:'payload'::jsonb ->> 'greeting' is null and :'with_ad'::jsonb ->> 'greeting' = 'Titta in!',
	'the greeting when there is one');
select test.assert(
	:'preview'::jsonb - 'ad' = :'payload'::jsonb -> 'model'
		and :'preview'::jsonb ->> 'ad' = 'https://qasa.example/model',
	'the preview is what the link shows');

-- The link follows the home.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3500a02"}', false);
set role authenticated;
update public.furniture_place set x = 0.4;
insert into public.plan_rooms (listing_id, plan_url, rooms) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png',
		'[{"name": "Matrum", "x1": 0.1, "y1": 0.1, "x2": 0.6, "y2": 0.5}]');
select test.assert(
	public.shared_model(:'token') #>> '{model,rooms,0,name}' = 'Matrum'
		and public.shared_model(:'token') #>> '{model,furniture,0,x}' = '0.4',
	'moved furniture and corrected rooms show');
insert into public.plan_measure (listing_id, plan_url, room, x, y, width_cm) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png', 'Matrum', 0.35, 0.3, 420),
	('00000000-0000-0000-0000-0000e3500b01', '', 'Hemlig källare', null, null, 300);
select test.assert(
	public.shared_model(:'token') #> '{model,measures}' = '[{"room": "Matrum", "x": 0.35, "y": 0.3,
		"width_cm": 420, "length_cm": null, "height_cm": null, "width_ok": false, "length_ok": false}]',
	'what is measured on the plan shows, without who measured or rooms on no plan');
select test.assert(
	not (public.shared_model(:'token') #> '{model,doors,0}') ? 'width_cm'
		and not (public.shared_model(:'token') #> '{model,furniture,0}') ? 'height_cm',
	'nothing about a door or a height before a member has written it');
insert into public.plan_door (listing_id, plan_url, x, y, width_cm) values
	('00000000-0000-0000-0000-0000e3500b01', 'https://img.example/hemlig-ritning.png', 0.5, 0.3, 73);
update public.furniture set height_cm = 85 where name = 'Soffa';
select test.assert(
	public.shared_model(:'token') #> '{model,doors}' = '[{"x": 0.5, "y": 0.3, "width_cm": 73}]'
		and public.shared_model(:'token') #>> '{model,furniture,0,height_cm}' = '85',
	'a measured door and a piece''s height show');
update public.furniture set choice = 'sell' where name = 'Soffa';
select test.assert(
	not jsonb_path_exists(public.shared_model(:'token') #> '{model,furniture}', '$[*] ? (@.name == "Soffa")'),
	'what does not come along is not in the shared home');
update public.furniture set choice = 'buy' where name = 'Soffa';
select test.assert(
	jsonb_path_exists(public.shared_model(:'token') #> '{model,furniture}', '$[*] ? (@.name == "Soffa")'),
	'what is to be bought is');
update public.furniture set choice = null where name = 'Soffa';
reset role;

-- Another household sees nothing of it and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3500a03"}', false);
set role authenticated;
select test.assert((select count(*) from public.model_link) = 0, 'other households see no links');
select test.assert((select count(*) from public.model_link_view) = 0, 'nor their views');
update public.model_link set revoked_at = now();
delete from public.model_link;
reset role;
select test.assert((select count(*) from public.model_link where revoked_at is null) = 2,
	'another household cannot revoke or delete them');

-- Leo exports and revokes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e3500a02"}', false);
set role authenticated;
select public.export_my_data() -> 'model_link' as exported \gset
select test.assert(
	jsonb_array_length(:'exported'::jsonb) = 2
		and jsonb_array_length(:'exported'::jsonb -> 0 -> 'views')
			+ jsonb_array_length(:'exported'::jsonb -> 1 -> 'views') = 1
		and position(:'token' in :'exported') = 0,
	'the download holds the links and views without tokens');
update public.model_link set revoked_at = now() where id = :'link_id';
select test.assert_raises(
	format('update public.model_link set expires_at = now() where id = %L', :'link_id'),
	'permission denied', 'only revoking can be written');
update public.model_link set revoked_at = null where id = :'link_id';
select test.assert(public.shared_model(:'token') is null, 'a revoked link shows nothing, for good');
reset role;

update public.model_link set expires_at = now() - interval '1 second' where id = :'ad_id';
select test.assert(public.shared_model(:'ad_token') is null, 'an expired link shows nothing');
select test.assert(public.shared_model('nonsense') is null, 'nor does a made-up token');
