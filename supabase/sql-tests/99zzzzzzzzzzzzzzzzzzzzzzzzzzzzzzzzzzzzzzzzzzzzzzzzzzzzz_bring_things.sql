-- Tests for what friends bring to a move (spec 7.19, issue #455). Mia has a move;
-- Nora is in another household. Everything is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000e4550a01', 'mia.bring@example.com'),
	('00000000-0000-0000-0000-0000e4550a02', 'nora.bring@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-0000e4550c01', 'Miahemmet'),
	('00000000-0000-0000-0000-0000e4550c02', 'Norahemmet');
update public.profile set household_id = '00000000-0000-0000-0000-0000e4550c01'
	where id = '00000000-0000-0000-0000-0000e4550a01';
update public.profile set household_id = '00000000-0000-0000-0000-0000e4550c02'
	where id = '00000000-0000-0000-0000-0000e4550a02';
insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000e4550b01', '00000000-0000-0000-0000-0000e4550c01', 'Exempelgatan 3', 'apartment'),
	('00000000-0000-0000-0000-0000e4550b02', '00000000-0000-0000-0000-0000e4550c02', 'Exempelgatan 4', 'apartment');
insert into public.move_plan (id, household_id, listing_id, move_in_on) values
	('00000000-0000-0000-0000-0000e4550d01', '00000000-0000-0000-0000-0000e4550c01',
		'00000000-0000-0000-0000-0000e4550b01', current_date + 20),
	('00000000-0000-0000-0000-0000e4550d02', '00000000-0000-0000-0000-0000e4550c02',
		'00000000-0000-0000-0000-0000e4550b02', current_date + 20);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a01"}', false);
set role authenticated;
insert into public.move_part (plan_id, kind, day) values
	('00000000-0000-0000-0000-0000e4550d01', 'out', current_date + 20),
	('00000000-0000-0000-0000-0000e4550d01', 'in', current_date + 21);
select id as out_id from public.move_part where kind = 'out' \gset
select id as in_id from public.move_part where kind = 'in' \gset
\set ladder '00000000-0000-4000-8000-0000e4550e01'
\set secret '00000000-0000-4000-8000-0000e4550e02'
\set sofa '00000000-0000-4000-8000-0000e4550e03'
insert into public.move_item (id, plan_id, list, name, note, price, from_friends) values
	(:'ladder', '00000000-0000-0000-0000-0000e4550d01', 'buy', 'Stege', 'Hemlig anteckning', 499, true),
	(:'secret', '00000000-0000-0000-0000-0000e4550d01', 'buy', 'Ny madrass', null, 3999, false),
	(:'sofa', '00000000-0000-0000-0000-0000e4550d01', 'part', 'Soffa', null, null, true);
select test.assert((select not from_friends from public.move_item where id = :'sofa'), 'only what is to be bought is asked for');
select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', array['trailer', 'straps'], ' Vilken pizza? ');
select test.assert((select asks = array['trailer', 'straps'] and food_question = 'Vilken pizza?' and not open
	from public.move_invite), 'the questions can be chosen before the invite is opened');
select test.assert_raises(
	$$select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', array['piano'], null)$$,
	'violates check', 'only what the app knows is asked for');
select public.open_move_invite('00000000-0000-0000-0000-0000e4550b01', 'sv');
select test.assert((select open and asks = array['trailer', 'straps'] from public.move_invite), 'opening it keeps them');
select token from public.helper_link where plan_id = '00000000-0000-0000-0000-0000e4550d01' \gset
select public.save_move_helper('00000000-0000-0000-0000-0000e4550b01', null, 'Bo', array[:'in_id']::uuid[], false, null) as bo_id \gset
reset role;

-- Another household.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a02"}', false);
set role authenticated;
select test.assert_raises(
	$$select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', '{}', null)$$,
	'not_found', 'another household asks for nothing in this one');
insert into public.move_item (id, plan_id, list, name, from_friends) values
	('00000000-0000-4000-8000-0000e4550e04', '00000000-0000-0000-0000-0000e4550d02', 'buy', 'Hink', true);
select test.assert_raises(
	format('update public.move_item set brought_by = %L', :'bo_id'),
	'violates foreign key', 'nor has this one''s friends bring things');
update public.move_helper set brings = array['van'];
reset role;
select test.assert((select brings = '{}' from public.move_helper where id = :'bo_id'), 'nor says what they bring');

-- Friends.
\set kim '00000000-0000-4000-8000-000000004551'
\set lo '00000000-0000-4000-8000-000000004552'
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert(public.shared_helper_page(:'token', false)::text not like '%Stege%', 'who only looks is told of no things');
select test.assert_raises(
	format('select public.save_move_brings(%L, %L, ''{}'', null, null, array[%L]::uuid[])', :'token', :'kim', :'ladder'),
	'not_coming', 'who has not answered brings nothing');
select public.answer_move_invite(:'token', :'kim', 'Kim', array[:'out_id']::uuid[], false, null, true);
select public.answer_move_invite(:'token', :'lo', 'Lo', array[:'out_id']::uuid[], false, null, true);
select public.my_move_answer(:'token', :'kim') as answer \gset
select test.assert(
	:'answer'::jsonb -> 'bring' = jsonb_build_object(
		'asks', '["trailer", "straps"]'::jsonb, 'said', false, 'things', '[]'::jsonb, 'own', null, 'food_question', 'Vilken pizza?', 'food', null,
		'items', jsonb_build_array(jsonb_build_object(
			'id', :'ladder', 'name', 'Stege', 'quantity', null, 'mine', false, 'taken', false, 'who', null))),
	'a friend sees what is asked for, and only what is marked');
select test.assert(
	:'answer' not like '%madrass%' and :'answer' not like '%Soffa%' and :'answer' not like '%Hemlig%' and :'answer' not like '%499%',
	'never the rest of the list, a note or a price');
select public.save_move_brings(:'token', :'kim', '{}', null, null, array[:'ladder']::uuid[], '{}');
select public.save_move_brings(:'token', :'kim', '{}', null, null, array[:'ladder']::uuid[], '{}');
select test.assert_raises(
	format('select public.save_move_brings(%L, %L, ''{}'', null, null, array[%L]::uuid[])', :'token', :'lo', :'ladder'),
	'item_taken', 'a thing is brought by one');
select public.save_move_brings(:'token', :'lo', '{}', null, null, '{}', array[:'ladder']::uuid[]);
select test.assert(public.my_move_answer(:'token', :'kim') @? '$.bring.items[*] ? (@.mine == true)', 'and nobody else gives it back');
select test.assert_raises(
	format('select public.save_move_brings(%L, %L, ''{}'', null, null, array[%L]::uuid[])', :'token', :'kim', :'secret'),
	'item_taken', 'what is not marked cannot be taken');
select public.save_move_brings(:'token', :'kim', array['trailer', 'trailer', 'straps'], ' Pirra ', 'Vesuvio');
select test.assert(
	public.my_move_answer(:'token', :'kim') -> 'bring' @> '{"said": true, "things": ["straps", "trailer"], "own": "Pirra", "food": "Vesuvio"}',
	'a friend says what they bring and eat');
select test.assert_raises(
	format('select public.save_move_brings(%L, %L, %L, null, null)', :'token', :'kim', '{piano}'),
	'violates check', 'and nothing else');
select test.assert(public.my_move_answer(:'token', :'lo')::text not like '%Kim%', 'names are not shown unless the household says so');
reset role;
update public.move_invite set show_names = true where plan_id = '00000000-0000-0000-0000-0000e4550d01';
update public.move_helper set named = true where name = 'Kim' and plan_id = '00000000-0000-0000-0000-0000e4550d01';
set role anon;
select test.assert(
	public.my_move_answer(:'token', :'lo') -> 'bring' -> 'items' -> 0 @> '{"who": "Kim", "taken": true, "mine": false}', 'and then they are');
reset role;

-- The notice.
set role service_role;
select r as told from jsonb_array_elements(public.pending_helper_answers()) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4550d01' \gset
select test.assert(:'told'::jsonb -> 'answers'
	@> '[{"name": "Kim", "things": ["straps", "trailer"], "own": "Pirra", "items": ["Stege"], "bring_new": true, "jobs_new": false}]',
	'the notice says what each brings');
insert into public.move_helper_notice (plan_id, user_id, told_until)
	values ((:'told'::jsonb ->> 'plan_id')::uuid, (:'told'::jsonb ->> 'user_id')::uuid, (:'told'::jsonb ->> 'until')::timestamptz);
reset role;
set role anon;
select public.save_move_brings(:'token', :'kim', array['trailer'], null, 'Vesuvio');
reset role;
set role service_role;
select test.assert((select r -> 'answers' from jsonb_array_elements(public.pending_helper_answers()) r
	where r ->> 'plan_id' = '00000000-0000-0000-0000-0000e4550d01')
	@> '[{"name": "Kim", "jobs_only": true, "jobs_new": false, "bring_new": true}]', 'a change is told too');
reset role;

-- Wanting nothing is an answer, and another question can ask everybody again.
set role anon;
select public.save_move_brings(:'token', :'kim', array['trailer'], null, '');
select test.assert(public.my_move_answer(:'token', :'kim') -> 'bring' ->> 'food' = '', 'no food is an answer');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a01"}', false);
set role authenticated;
select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', array['trailer', 'straps'], 'Vilken pizza? ');
select test.assert((select food = '' from public.move_helper where name = 'Kim'), 'the answers are kept');
select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', array['trailer', 'straps'], 'Vilken sushi?', true);
select test.assert((select food is null from public.move_helper where name = 'Kim'), 'unless it is asked again');
select public.set_move_asks('00000000-0000-0000-0000-0000e4550b01', array['trailer', 'straps'], 'Vilken pizza?');
reset role;
select set_config('request.jwt.claims', '{}', false);

-- Other parts than before keep what they bring; no part at all gives it back.
set role anon;
select public.answer_move_invite(:'token', :'kim', 'Kim', array[:'in_id']::uuid[], false, null);
select test.assert(
	public.my_move_answer(:'token', :'kim') -> 'bring' @> '{"things": ["trailer"]}'
	and public.my_move_answer(:'token', :'kim') @? '$.bring.items[*] ? (@.mine == true)',
	'who comes to another part brings the same');
select public.answer_move_invite(:'token', :'kim', 'Kim', '{}', true, null);
select test.assert(
	public.my_move_answer(:'token', :'kim') -> 'bring' @> '{"things": [], "food": null}'
	and public.my_move_answer(:'token', :'lo') -> 'bring' -> 'items' -> 0 @> '{"taken": false}',
	'who cannot come brings nothing, and the thing can be taken again');
select public.save_move_brings(:'token', :'lo', '{}', null, null, array[:'ladder']::uuid[], '{}');
select public.save_move_brings(:'token', :'lo', '{}', null, null, '{}', array[:'ladder']::uuid[]);
select public.save_move_brings(:'token', :'lo', '{}', null, null, array[:'ladder']::uuid[], '{}');
reset role;
delete from public.move_part where id = :'out_id';
select test.assert((select brought_by is null from public.move_item where id = :'ladder'), 'nor does who came to a part that is taken away');

-- The members write it down, and it follows who it is about.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a01"}', false);
set role authenticated;
update public.move_item set brought_by = :'bo_id' where id = :'ladder';
update public.move_helper set brings = array['van'], food = 'Margherita' where id = :'bo_id';
reset role;
select set_config('request.jwt.claims', '{}', false);
set role anon;
select public.answer_move_invite(:'token', '00000000-0000-4000-8000-000000004553', 'Bo', array[:'in_id']::uuid[], false, null);
select public.save_move_brings(:'token', '00000000-0000-4000-8000-000000004553', array['straps'], null, 'Hawaii');
reset role;
select id as answer_id from public.move_helper where guest_id = '00000000-0000-4000-8000-000000004553' \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a01"}', false);
set role authenticated;
select public.merge_move_helpers(:'answer_id', :'bo_id');
select test.assert(
	(select brought_by from public.move_item where id = :'ladder') = :'answer_id'
	and (select brings = array['straps', 'van'] and food = 'Hawaii' from public.move_helper where id = :'answer_id'),
	'what was written down follows, and what they said themselves counts');
select test.assert(
	public.export_my_data() @? '$.**.move_helper[*] ? (@.food == "Hawaii" && @.brings[*] == "van")'
	and public.export_my_data() @? '$.**.move_invite ? (@.food_question == "Vilken pizza?" && @.asks[*] == "trailer")'
	and public.export_my_data() @? '$.**.move_item[*] ? (@.from_friends == true && @.brought_by != null)',
	'the download has it all');
select public.close_move_invite('00000000-0000-0000-0000-0000e4550b01');
reset role;

-- Closed: only what is theirs.
select set_config('request.jwt.claims', '{}', false);
set role anon;
select test.assert(
	public.my_move_answer(:'token', '00000000-0000-4000-8000-000000004553') -> 'bring' @> '{"asks": [], "things": ["straps", "van"], "items": [{"mine": true}]}',
	'a closed invite shows what they bring');
select test.assert_raises(
	format('select public.save_move_brings(%L, %L, %L, null, null)', :'token', '00000000-0000-4000-8000-000000004553', '{}'),
	'invite_closed', 'and changes nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000e4550a01"}', false);
set role authenticated;
update public.move_item set from_friends = false where id = :'ladder';
select test.assert((select brought_by is null from public.move_item where id = :'ladder'), 'what is not asked for any more is the household''s to buy');
-- A person who is removed brings nothing.
update public.move_item set from_friends = true, brought_by = :'answer_id' where id = :'ladder';
delete from public.move_helper where id = :'answer_id';
select test.assert((select from_friends and brought_by is null from public.move_item where id = :'ladder'), 'the thing is there when its friend is removed');
reset role;
