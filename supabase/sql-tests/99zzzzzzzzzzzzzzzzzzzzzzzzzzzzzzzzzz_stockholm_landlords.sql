-- Tests that every database has the catalog rows that the adapters for Telge
-- Bostäder, Sollentunahem and Sveafastigheter save under (spec 5, 7.10).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(
		select count(*) from public.landlord
		where id in ('telge_bostader', 'sollentunahem', 'sveafastigheter')
			and municipality = any (municipalities)
	) = 3,
	'the catalog has the three landlords, each in its own municipality'
);
select test.assert(
	not exists (
		select 1 from public.landlord l, unnest(l.municipalities) as name
		where l.id in ('telge_bostader', 'sollentunahem', 'sveafastigheter')
			and not exists (select 1 from public.town t where t.municipality = name)
	),
	'every municipality they let homes in is one the towns use'
);
