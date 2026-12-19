-- Tests for the landlords seeded from Boio (spec 5, 7.10). Runs after
-- 95_landlords.sql, where user a is an admin and user c a member.

\set ON_ERROR_STOP on
\set QUIET on

select test.assert(
	(select count(*) from public.landlord where boio_slug is not null) >= 100,
	'the catalog holds the landlords seeded from Boio'
);
select test.assert(
	(select count(*) from public.landlord where boio_slug is not null and cardinality(municipalities) = 0) = 0,
	'every seeded landlord has its municipalities'
);
select test.assert(
	(select bool_and(municipality = municipalities[1]) from public.landlord where boio_slug is not null),
	'a seeded landlord''s main municipality is its first'
);

-- Members read the new columns with the rest of the catalog.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
set role authenticated;
select test.assert(
	(select count(*) from public.landlord where boio_slug is not null) >= 100,
	'a member reads the Boio landlords'
);
reset role;

-- An admin still adds a landlord by hand; it has no Boio page.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
set role authenticated;
select public.admin_save_landlord('pahitte_hem', 'Påhitte Hem', 'Ystad', null, true);
select test.assert(
	(select boio_slug is null and municipalities = '{}' from public.landlord where id = 'pahitte_hem'),
	'a landlord added by hand has no Boio page'
);
reset role;
