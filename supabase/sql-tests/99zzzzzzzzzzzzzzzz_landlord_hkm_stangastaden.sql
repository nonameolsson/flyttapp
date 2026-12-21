-- Tests that every database has the catalog rows the HKM and Stångåstaden
-- adapters save under (spec 5).

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(select count(*) from public.landlord where id in ('hkm', 'stangastaden')) = 2,
	'the catalog has HKM and Stångåstaden'
);
select test.assert(
	(select count(*) from public.landlord where lower(name) in ('hkm', 'stångåstaden')) = 2,
	'each is in the catalog once'
);
