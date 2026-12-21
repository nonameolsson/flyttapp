-- Every landlord with its own adapter (LANDLORD_ADAPTERS in
-- src/lib/landlords.ts) is in the catalog in every database, so its
-- listings are not refused as unknown_source (spec 5).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(select count(*) from public.landlord
		where id in ('mkb_fastighets_ab', 'hkm', 'stangastaden')) = 3,
	'the catalog has every landlord that has an adapter'
);

set role service_role;
select test.assert(
	public.ingest_listings('stangastaden', '[]'::jsonb) = '{"found": 0, "new": 0}'::jsonb,
	'Stångåstaden is a fetched source'
);
select test.assert(
	public.ingest_listings('hkm', '[]'::jsonb) = '{"found": 0, "new": 0}'::jsonb,
	'HKM is a fetched source'
);
reset role;
