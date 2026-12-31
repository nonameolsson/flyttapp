-- Tests that every database has the catalog row that Balder's adapter saves
-- under (spec 5, 7.10).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(
		select municipality = any (municipalities) and cardinality(municipalities) = 42
		from public.landlord where id = 'balder'
	),
	'the catalog has Balder, with every municipality it lets homes in'
);
select test.assert(
	not exists (
		select 1 from public.landlord l, unnest(l.municipalities) as name
		where l.id = 'balder'
			and not exists (select 1 from public.town t where t.municipality = name)
	),
	'every municipality Balder lets homes in is one the towns use'
);
