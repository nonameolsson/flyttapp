-- Tests that every database has the catalog row that Thule Fastigheter's
-- adapter saves under, with the municipalities it lets homes in (spec 5, 7.10).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(
		select municipalities @> array['Simrishamn', 'Växjö', 'Alvesta', 'Göteborg', 'Skövde', 'Lilla Edet']
		from public.landlord where id = 'thule_fastigheter'
	),
	'the catalog has Thule Fastigheter in every municipality it lets homes in'
);
select test.assert(
	not exists (
		select 1 from public.landlord l, unnest(l.municipalities) as name
		where l.id = 'thule_fastigheter'
			and not exists (select 1 from public.town t where t.municipality = name)
	),
	'every one of them is a municipality the towns use'
);
