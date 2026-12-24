-- Tests that every database has the catalog row that Stena Fastigheter's
-- adapter saves under, with the municipalities it lets homes in (spec 5, 7.10).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(
		select municipalities @> array['Landskrona', 'Nacka', 'Malmö']
		from public.landlord where id = 'stena_fastigheter'
	),
	'the catalog has Stena Fastigheter in every municipality it lets homes in itself'
);
select test.assert(
	not exists (
		select 1 from public.landlord l, unnest(l.municipalities) as name
		where l.id = 'stena_fastigheter'
			and not exists (select 1 from public.town t where t.municipality = name)
	),
	'every one of them is a municipality the towns use'
);
