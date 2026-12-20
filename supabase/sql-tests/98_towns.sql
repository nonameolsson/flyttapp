-- Tests for the town list and the town search (spec 7.10). Runs after
-- 95_landlords.sql, where Carol added a Simrishamn search area.

\set ON_ERROR_STOP on
\set QUIET on

set role anon;
select test.assert_raises('select * from public.town', 'permission denied', 'anon cannot read towns');
select test.assert_raises(
	$$select * from public.search_towns('Sim')$$, 'permission denied', 'anon cannot search towns'
);
reset role;

select test.assert((select count(*) > 20000 from public.town), 'the town list holds the villages too');
select test.assert(
	(select count(*) = 1 from public.town where id = 2723305 and name = 'Baskemölla' and population < 1000),
	'a village under 1,000 inhabitants is listed'
);
select test.assert(
	(select count(*) = 0 from public.town where id = 2711537 and name <> 'Göteborg'),
	'Göteborg has its Swedish name'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;

select test.assert(
	(select name = 'Simrishamn' and municipality = 'Simrishamn' and county = 'Skåne län'
		from public.search_towns('simrish') limit 1),
	'a prefix finds the town, with its municipality and county'
);
select test.assert(
	exists (select 1 from public.search_towns('angelholm') where name = 'Ängelholm'),
	'the search ignores å, ä and ö'
);
select test.assert(
	(select name from public.search_towns('Malmö') limit 1) = 'Malmö',
	'the exact name comes first'
);
select test.assert(
	exists (select 1 from public.search_towns('baskem') where name = 'Baskemölla' and municipality = 'Simrishamn'),
	'a village is found by a prefix'
);
select test.assert(
	(select count(*) from public.search_towns('Simrishamn')) > 1,
	'the municipality finds the other towns in it'
);
select test.assert(
	(select count(*) from public.search_towns('')) = 0
		and (select count(*) from public.search_towns(null)) = 0
		and (select count(*) from public.search_towns('%')) = 0,
	'an empty query or a LIKE wildcard finds nothing'
);
select test.assert((select count(*) from public.search_towns('s')) = 8, 'at most eight towns');
select test.assert_raises(
	$$insert into public.town (id, name, municipality, county, lat, lng) values (1, 'X', 'X', 'X', 56, 14)$$,
	'permission denied',
	'members cannot add towns'
);

-- An area remembers the town it was picked from.
insert into public.search_area (name, center_lat, center_lng, town_id)
select name, lat, lng, id from public.town where id = 2712628; -- Gärsnäs in Simrishamn; Säffle has one too
select test.assert(
	(select t.municipality from public.search_area a join public.town t on t.id = a.town_id
		where a.name = 'Gärsnäs') = 'Simrishamn',
	'an area links to its town'
);
select test.assert_raises(
	$$insert into public.search_area (name, center_lat, center_lng, town_id) values ('X', 56, 14, -1)$$,
	'foreign key',
	'an area cannot link to a town that does not exist'
);
reset role;
