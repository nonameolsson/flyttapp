-- Tests for the household rating after a viewing (spec 7.15). Ari and Bo
-- share a household, Cy has another. Uses its own made-up people and
-- listings so earlier files stay as they are.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-000000000601', 'ari@example.com'),
	('00000000-0000-0000-0000-000000000602', 'bo@example.com'),
	('00000000-0000-0000-0000-000000000603', 'cy@example.com');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000603"}', false);
set role authenticated;
select public.create_household('Cys hushåll');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000601"}', false);
select public.create_household('Aris hushåll');
select public.invite_household_member('bo@example.com');
reset role;

insert into public.listing (id, household_id, address, type) values
	('00000000-0000-0000-0000-00000000a601',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000601'),
		'Påhittade gatan 1', 'apartment'),
	('00000000-0000-0000-0000-00000000a602',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000601'),
		'Påhittade gatan 2', 'apartment'),
	('00000000-0000-0000-0000-00000000a603',
		(select household_id from public.profile where id = '00000000-0000-0000-0000-000000000603'),
		'Annan gata 3', 'house');

set role anon;
select test.assert_raises(
	'select * from public.listing_rating', 'permission denied', 'anon cannot read ratings'
);
select test.assert_raises(
	$$select * from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])$$,
	'permission denied',
	'anon cannot call listing_ratings()'
);
reset role;

-- Ari rates the first listing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000601"}', false);
set role authenticated;

insert into public.listing_rating (listing_id, overall, light, kitchen_bath, noise, comment)
values ('00000000-0000-0000-0000-00000000a601', 4, 5, 5, 3, 'Ljust och fint');

select test.assert(
	(select count(*) = 1 and bool_and(user_id = auth.uid())
			and bool_and(household_id = private.current_household_id())
		from public.listing_rating),
	'a rating belongs to the member and their household'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, user_id, overall)
		values ('00000000-0000-0000-0000-00000000a602', '00000000-0000-0000-0000-000000000602', 3)$$,
	'permission denied',
	'a member cannot rate for the other member'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, overall)
		values ('00000000-0000-0000-0000-00000000a603', 3)$$,
	'listing_not_in_household',
	'a listing of another household cannot be rated'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, overall)
		values ('00000000-0000-0000-0000-00000000a602', 6)$$,
	'listing_rating_overall_check',
	'ratings are 1 to 5'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, comment)
		values ('00000000-0000-0000-0000-00000000a602', '  ')$$,
	'listing_rating_not_empty',
	'an empty rating is refused'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, comment)
		values ('00000000-0000-0000-0000-00000000a602', 'Hyresvärdens nr 19900101-1234')$$,
	'listing_rating_comment_check',
	'a personnummer in the comment is refused'
);

-- Bo has not rated: he sees that Ari has, but not her values.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602"}', false);
select test.assert((select count(*) = 0 from public.listing_rating), 'Bo cannot read Ari''s row');
select test.assert(
	(select count(*) = 1 and bool_and(not own and not revealed and overall is null
			and light is null and comment is null)
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])),
	'listing_ratings() hides the other member''s values until the caller has rated'
);
select test.assert(
	(select count(*) = 0 from public.listing_rating
		where user_id = '00000000-0000-0000-0000-000000000601'),
	'the select policy covers only the caller''s own rows'
);
update public.listing_rating set overall = 1;
delete from public.listing_rating;
reset role;
select test.assert(
	(select overall = 4 from public.listing_rating
		where user_id = '00000000-0000-0000-0000-000000000601'),
	'Bo cannot change or remove Ari''s rating'
);

-- Bo rates too: now both see each other's values.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602"}', false);
set role authenticated;
insert into public.listing_rating (listing_id, overall, light, kitchen_bath)
values ('00000000-0000-0000-0000-00000000a601', 5, 4, 2)
on conflict (listing_id, user_id) do update set overall = excluded.overall;
select test.assert(
	(select count(*) = 2 and bool_and(revealed)
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])),
	'once both have rated, both rows are revealed'
);
select test.assert(
	(select overall = 4 and comment = 'Ljust och fint'
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])
		where not own),
	'Bo sees Ari''s values after rating'
);
-- An upsert of his own row works (the app saves this way).
insert into public.listing_rating (listing_id, overall, light, kitchen_bath)
values ('00000000-0000-0000-0000-00000000a601', 4, 4, 2)
on conflict (listing_id, user_id) do update set overall = excluded.overall;
select test.assert(
	(select overall = 4 from public.listing_rating), 'a member can change their own rating'
);

-- Cy, in another household, sees nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000603"}', false);
select test.assert((select count(*) = 0 from public.listing_rating), 'Cy sees no ratings');
select test.assert(
	(select count(*) = 0
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])),
	'listing_ratings() shows nothing of another household'
);

-- The export holds the caller's ratings, and the other's where both rated.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000601"}', false);
select public.export_my_data()::jsonb as ari \gset
select test.assert(
	(select jsonb_array_length(l -> 'listing_rating') = 2
			and l -> 'listing_rating' -> 0 ->> 'user_id' = 'you'
			and l -> 'listing_rating' -> 1 ->> 'user_id' = 'other member'
			and not (l -> 'listing_rating' -> 0 ? 'household_id')
		from jsonb_array_elements((:'ari'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-00000000a601'),
	'the export holds both ratings, the other''s as "other member"'
);

-- Bo rates the second listing alone: Ari's export leaves it out.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602"}', false);
insert into public.listing_rating (listing_id, overall)
values ('00000000-0000-0000-0000-00000000a602', 2);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000601"}', false);
select public.export_my_data()::jsonb as ari \gset
select test.assert(
	(select jsonb_array_length(l -> 'listing_rating') = 0
		from jsonb_array_elements((:'ari'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-00000000a602'),
	'the export leaves out the other''s rating where the user has not rated'
);

-- Ari removes her rating: Bo's is hidden from her again.
delete from public.listing_rating where listing_id = '00000000-0000-0000-0000-00000000a601';
select test.assert(
	(select count(*) = 1 and bool_and(not own and not revealed and overall is null)
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a601']::uuid[])),
	'removing one''s own rating hides the other''s again'
);

-- Bo leaves the household and takes his ratings along.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000602"}', false);
select test.assert(public.leave_household() = 'left', 'Bo leaves the household');
reset role;
select test.assert(
	(select count(*) = 0 from public.listing_rating
		where user_id = '00000000-0000-0000-0000-000000000602'),
	'a member who leaves takes their ratings along'
);
