-- Tests for the checklist of a viewing (issue #193, spec 7.15). Ada and Bea
-- share a household, Cleo has another. Made-up people and listings.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-0000000019a1', 'ada.viewing@example.com'),
	('00000000-0000-0000-0000-0000000019a2', 'bea.viewing@example.com'),
	('00000000-0000-0000-0000-0000000019a3', 'cleo.viewing@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a3"}', false);
set role authenticated;
select public.create_household('Cleos hushåll');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a1"}', false);
select public.create_household('Adas hushåll');
select public.invite_household_member('bea.viewing@example.com');
reset role;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-0000000193a1',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019a1'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-0000000193a3',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-0000000019a3'),
		'Annan gata 3', 'house');

set role anon;
select test.assert_raises(
	'select * from public.viewing_check', 'permission denied', 'anon cannot read viewing checks'
);
reset role;

-- Ada ticks an item, the way the app saves: only the field that changed.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a1"}', false);
set role authenticated;
insert into public.viewing_check (listing_id, kind, item, done)
values ('00000000-0000-0000-0000-0000000193a1', 'check', 'water_pressure', true)
on conflict (listing_id, item) do update
	set listing_id = excluded.listing_id, kind = excluded.kind, item = excluded.item,
		done = excluded.done;
select test.assert(
	(select done and answer is null and updated_by = auth.uid()
			and household_id = private.current_household_id()
		from public.viewing_check),
	'a tick belongs to the household and says who set it'
);

-- She marks how it was: the tick stays, and only the three marks exist.
insert into public.viewing_check (listing_id, kind, item, mark)
values ('00000000-0000-0000-0000-0000000193a1', 'check', 'water_pressure', 'good')
on conflict (listing_id, item) do update
	set listing_id = excluded.listing_id, kind = excluded.kind, item = excluded.item,
		mark = excluded.mark;
select test.assert(
	(select done and mark = 'good' from public.viewing_check),
	'a mark is saved apart from the tick'
);
select test.assert_raises(
	$$update public.viewing_check set mark = 'great'$$,
	'viewing_check_mark_check',
	'a mark that does not exist is refused'
);

-- Bea answers the same item: Ada's tick stays.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a2"}', false);
insert into public.viewing_check (listing_id, kind, item, answer)
values ('00000000-0000-0000-0000-0000000193a1', 'check', 'water_pressure', 'Bra tryck')
on conflict (listing_id, item) do update
	set listing_id = excluded.listing_id, kind = excluded.kind, item = excluded.item,
		answer = excluded.answer;
select test.assert(
	(select count(*) = 1 and bool_and(done and mark = 'good' and answer = 'Bra tryck' and updated_by = auth.uid())
		from public.viewing_check),
	'both members change the same row, one field each'
);
select test.assert_raises(
	$$insert into public.viewing_check (listing_id, item, answer)
		values ('00000000-0000-0000-0000-0000000193a1', 'noise', 'Nr 19900101-1234')$$,
	'viewing_check_answer_check',
	'a personnummer in an answer is refused'
);
select test.assert_raises(
	$$insert into public.viewing_check (listing_id, item)
		values ('00000000-0000-0000-0000-0000000193a1', 'Fråga 19900101-1234')$$,
	'viewing_check_item_check',
	'a personnummer in an item is refused'
);
select test.assert_raises(
	$$insert into public.viewing_check (listing_id, item)
		values ('00000000-0000-0000-0000-0000000193a1', '  ')$$,
	'viewing_check_item_check',
	'an empty item is refused'
);
select test.assert_raises(
	$$insert into public.viewing_check (listing_id, item)
		values ('00000000-0000-0000-0000-0000000193a3', 'noise')$$,
	'listing_not_in_household',
	'a listing of another household has no checklist here'
);
select test.assert_raises(
	$$update public.viewing_check set listing_id = '00000000-0000-0000-0000-0000000193a3'$$,
	'listing_not_in_household',
	'an item cannot move to another household''s listing'
);
select test.assert_raises(
	$$update public.viewing_check set updated_by = '00000000-0000-0000-0000-0000000019a1'$$,
	'permission denied',
	'a member cannot say someone else changed an item'
);

-- Cleo, in another household, sees and changes nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a3"}', false);
select test.assert((select count(*) = 0 from public.viewing_check), 'Cleo sees no items');
update public.viewing_check set done = false;
delete from public.viewing_check;

-- The export has the item, the other member as "other member".
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a1"}', false);
select test.assert(
	(select done from public.viewing_check), 'Cleo could not change or remove it'
);
select public.export_my_data()::jsonb as ada \gset
select test.assert(
	(select jsonb_array_length(l -> 'viewing_check') = 1
			and l -> 'viewing_check' -> 0 ->> 'answer' = 'Bra tryck'
			and l -> 'viewing_check' -> 0 ->> 'mark' = 'good'
			and l -> 'viewing_check' -> 0 ->> 'updated_by' = 'other member'
			and not (l -> 'viewing_check' -> 0 ? 'household_id')
		from jsonb_array_elements((:'ada'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-0000000193a1'),
	'the export holds the checklist'
);

-- A deleted account leaves the shared item behind, without a name.
reset role;
select set_config('request.jwt.claims', '{}', false);
delete from auth.users where id = '00000000-0000-0000-0000-0000000019a2';
select test.assert(
	(select done and updated_by is null from public.viewing_check
		where listing_id = '00000000-0000-0000-0000-0000000193a1'),
	'the item stays when the member who changed it deletes their account'
);

-- Either member can remove an item.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000019a1"}', false);
set role authenticated;
delete from public.viewing_check where item = 'water_pressure';
select test.assert((select count(*) = 0 from public.viewing_check), 'a member can remove an item');
reset role;
