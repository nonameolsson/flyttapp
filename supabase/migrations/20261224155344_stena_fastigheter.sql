-- Stena Fastigheter has an adapter (spec 5, issue #295) and needs a row in the
-- catalog, which `ingest_listings()` asks for. An admin may have added it by
-- hand, with no municipalities: then only those are filled in. They are the
-- ones where Stena let homes on its own site on 2026-12-24.
insert into public.landlord (id, name, municipality, municipalities, website)
select 'stena_fastigheter', 'Stena Fastigheter', 'Landskrona',
	array['Landskrona', 'Nacka', 'Malmö'], 'https://www.stenafastigheter.se/'
where not exists (
	select 1 from public.landlord
	where id = 'stena_fastigheter' or lower(name) = 'stena fastigheter'
);

update public.landlord
set municipalities = municipalities || (
	select coalesce(array_agg(m.name order by m.place), '{}')
	from unnest(array['Landskrona', 'Nacka', 'Malmö']) with ordinality as m (name, place)
	where m.name <> all (municipalities)
)
where id = 'stena_fastigheter';
