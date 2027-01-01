-- Tests for a viewing only one of the two went to, and for telling a member
-- that the other has rated (spec 7.15, 7.4). Rut and Rune share a household;
-- Sara has one of her own. All data is made up.

\set ON_ERROR_STOP on
\set QUIET on

insert into auth.users (id, email) values
	('00000000-0000-0000-0000-00000000a701', 'rut@example.com'),
	('00000000-0000-0000-0000-00000000a702', 'rune@example.com'),
	('00000000-0000-0000-0000-00000000a703', 'sara@example.com');
insert into public.household (id, name) values
	('00000000-0000-0000-0000-00000000a7f1', 'Betygshemmet'),
	('00000000-0000-0000-0000-00000000a7f2', 'Ensamma hemmet');
update public.profile set household_id = '00000000-0000-0000-0000-00000000a7f1', display_name = 'Rut'
	where id = '00000000-0000-0000-0000-00000000a701';
update public.profile set household_id = '00000000-0000-0000-0000-00000000a7f1', display_name = 'Rune'
	where id = '00000000-0000-0000-0000-00000000a702';
update public.profile set household_id = '00000000-0000-0000-0000-00000000a7f2', display_name = 'Sara'
	where id = '00000000-0000-0000-0000-00000000a703';
insert into public.listing (id, household_id, address) values
	('00000000-0000-0000-0000-00000000a7a1', '00000000-0000-0000-0000-00000000a7f1', 'Betygsgatan 1'),
	('00000000-0000-0000-0000-00000000a7a2', '00000000-0000-0000-0000-00000000a7f2', 'Ensamgatan 2');
delete from public.rating_notice;

create function test.rater(p_last text)
returns void
language sql
as $$
	select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000' || p_last || '"}', false);
$$;
grant execute on function test.rater(text) to authenticated;

-- What a member would be told a minute later.
create function test.rating_items(p_last text)
returns jsonb
language plpgsql
as $$
begin
	alter table public.listing_rating disable trigger user;
	update public.listing_rating set updated_at = now() - interval '1 minute';
	alter table public.listing_rating enable trigger user;
	return coalesce((
		select r -> 'items' from jsonb_array_elements(public.pending_rating_notices()) r
		where r ->> 'user_id' = '00000000-0000-0000-0000-00000000' || p_last
	), '[]'::jsonb);
end;
$$;

-- Rut rates. Rune has said nothing: no values, and a notice without them.
select test.rater('a701');
set role authenticated;
insert into public.listing_rating (listing_id, overall, light, comment)
	values ('00000000-0000-0000-0000-00000000a7a1', 4, 2, 'Mörkt men fint');
select test.assert_raises(
	'select * from public.rating_notice', 'permission denied', 'members cannot read the queue'
);
select test.assert_raises(
	'select public.pending_rating_notices()', 'permission denied', 'or what is to be told'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, not_there)
		values ('00000000-0000-0000-0000-00000000a7a2', true)$$,
	'listing_not_in_household',
	'another household''s home cannot be marked'
);
select test.rater('a702');
select test.assert(
	(select count(*) = 1 and bool_and(not revealed and overall is null and light is null
			and comment is null and not not_there)
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a7a1']::uuid[])),
	'before Rune has said anything he gets no values'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id) values ('00000000-0000-0000-0000-00000000a7a1')$$,
	'listing_rating_not_empty',
	'a row that says nothing is refused, so it cannot reveal anything'
);
select test.assert_raises(
	$$insert into public.listing_rating (listing_id, not_there, overall)
		values ('00000000-0000-0000-0000-00000000a7a1', true, 3)$$,
	'listing_rating_not_empty',
	'nobody rates a home and was not there'
);
reset role;

select test.assert(
	public.pending_rating_notices() = '[]'::jsonb, 'nothing is told before it has settled'
);
select test.assert(
	(select jsonb_array_length(i) = 1 and i -> 0 ->> 'other_name' = 'Rut'
			and i -> 0 -> 'mine' = 'null'::jsonb
			and i::text not like '%Mörkt%' and not (i -> 0 ? 'overall')
		from test.rating_items('a702') i),
	'then Rune is told that Rut has rated, without the values'
);
select test.assert(test.rating_items('a701') = '[]'::jsonb, 'Rut is not told of her own rating');

-- She changes it: still one notice, which waits again.
select test.rater('a701');
set role authenticated;
insert into public.listing_rating (listing_id, overall, not_there)
	values ('00000000-0000-0000-0000-00000000a7a1', 5, false)
	on conflict (listing_id, user_id) do update
		set overall = excluded.overall, not_there = excluded.not_there;
reset role;
select test.assert(public.pending_rating_notices() = '[]'::jsonb, 'a changed rating settles again');
select test.assert(
	jsonb_array_length(test.rating_items('a702')) = 1, 'and is told once'
);

-- A hidden home and one that came to nothing are not told of.
insert into public.listing_hidden (listing_id, household_id, hidden_by) values
	('00000000-0000-0000-0000-00000000a7a1', '00000000-0000-0000-0000-00000000a7f1',
		'00000000-0000-0000-0000-00000000a701');
select test.assert(test.rating_items('a702') = '[]'::jsonb, 'a hidden home is not told of');
delete from public.listing_hidden where listing_id = '00000000-0000-0000-0000-00000000a7a1';

-- Told: a later change tells nothing more.
delete from public.rating_notice;
select test.rater('a701');
set role authenticated;
update public.listing_rating set overall = 4;
reset role;
select test.assert(
	not exists (select 1 from public.rating_notice), 'a rating that is changed later is not news'
);

-- Rune was not there: he sees Rut's rating, and she that none is coming.
insert into public.rating_notice (listing_id, user_id) values
	('00000000-0000-0000-0000-00000000a7a1', '00000000-0000-0000-0000-00000000a702');
select test.rater('a702');
set role authenticated;
insert into public.listing_rating (listing_id, not_there)
	values ('00000000-0000-0000-0000-00000000a7a1', true)
	on conflict do nothing;
select test.assert(
	(select revealed and overall = 4 and comment = 'Mörkt men fint'
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a7a1']::uuid[])
		where not own),
	'a member who was not there sees the other''s rating'
);
select public.export_my_data()::jsonb as rune \gset
select test.assert(
	(select jsonb_array_length(l -> 'listing_rating') = 2
			and l -> 'listing_rating' -> 0 -> 'not_there' = 'true'::jsonb
		from jsonb_array_elements((:'rune'::jsonb) -> 'listing') l
		where l ->> 'id' = '00000000-0000-0000-0000-00000000a7a1'),
	'the download has what the page shows'
);
reset role;
select test.assert(
	not exists (select 1 from public.rating_notice),
	'what Rune now sees is not told, and "not there" is no news to Rut'
);
select test.rater('a701');
set role authenticated;
select test.assert(
	(select not_there and overall is null
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a7a1']::uuid[])
		where not own),
	'Rut sees that Rune was not there'
);
-- Saying so on one phone never wipes a rating made on another.
insert into public.listing_rating (listing_id, not_there)
	values ('00000000-0000-0000-0000-00000000a7a1', true)
	on conflict do nothing;
select test.assert((select overall = 4 from public.listing_rating), 'a rating is not replaced');

-- He rates after all, which takes it back and is news to Rut.
select test.rater('a702');
insert into public.listing_rating (listing_id, overall, not_there)
	values ('00000000-0000-0000-0000-00000000a7a1', 2, false)
	on conflict (listing_id, user_id) do update
		set overall = excluded.overall, not_there = excluded.not_there;
reset role;
select test.assert(
	(select jsonb_array_length(i) = 1 and i -> 0 ->> 'other_name' = 'Rune'
			and i -> 0 ->> 'mine' = 'rated'
		from test.rating_items('a701') i),
	'Rut is told, as one who has rated herself'
);

-- He was there and has not rated: hers is hidden from him again, and his is not told.
set role authenticated;
delete from public.listing_rating;
select test.assert(
	(select bool_and(not revealed and overall is null)
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a7a1']::uuid[])),
	'removing what was said hides the other''s rating again'
);
reset role;
select test.assert(test.rating_items('a701') = '[]'::jsonb, 'a removed rating is not told');

-- Another household sees none of it.
select test.rater('a703');
set role authenticated;
select test.assert(
	(select count(*) = 0
		from public.listing_ratings(array['00000000-0000-0000-0000-00000000a7a1']::uuid[])),
	'another household sees nothing'
);
-- Someone searching alone rates, and there is nobody to tell.
insert into public.listing_rating (listing_id, overall)
	values ('00000000-0000-0000-0000-00000000a7a2', 3);
reset role;
select test.assert(
	not exists (select 1 from public.rating_notice where listing_id = '00000000-0000-0000-0000-00000000a7a2'),
	'a member alone in the household tells nobody'
);

drop function test.rating_items(text);
drop function test.rater(text);
