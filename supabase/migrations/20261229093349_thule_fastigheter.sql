-- Thule Fastigheter has an adapter (spec 5) and needs a row in the catalog,
-- which `ingest_listings()` asks for. An admin may have added it by hand, with
-- no municipalities: then only those are filled in. They are the ones where
-- Thule's own site said that it lets homes on 2026-12-29.
insert into public.landlord (id, name, municipality, municipalities, website)
select 'thule_fastigheter', 'Thule Fastigheter', 'Simrishamn',
	array['Simrishamn', 'Växjö', 'Alvesta', 'Göteborg', 'Skövde', 'Lilla Edet'],
	'https://bostad.thulehus.se/'
where not exists (
	select 1 from public.landlord
	where id = 'thule_fastigheter' or lower(name) = 'thule fastigheter'
);

update public.landlord
set municipalities = municipalities || (
	select coalesce(array_agg(m.name order by m.place), '{}')
	from unnest(array['Simrishamn', 'Växjö', 'Alvesta', 'Göteborg', 'Skövde', 'Lilla Edet'])
		with ordinality as m (name, place)
	where m.name <> all (municipalities)
)
where id = 'thule_fastigheter';
