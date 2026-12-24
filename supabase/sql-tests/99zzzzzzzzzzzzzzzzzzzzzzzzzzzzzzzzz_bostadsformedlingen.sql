-- Tests that every database has the catalog row Bostadsförmedlingen's adapter
-- saves under, for the towns it covers (spec 5, 7.10).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(select count(*) from public.landlord where id = 'bostadsformedlingen_stockholm') = 1,
	'the catalog has Bostadsförmedlingen i Stockholm'
);
select test.assert(
	(
		select municipalities @> (
			select array_agg(distinct municipality) from public.town where county like 'Stockholm%'
		)
		from public.landlord where id = 'bostadsformedlingen_stockholm'
	),
	'it covers every municipality in Stockholm county that has a town'
);
