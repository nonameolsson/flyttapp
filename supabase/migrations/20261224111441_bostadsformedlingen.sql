-- Bostadsförmedlingen i Stockholm (spec 5) has an adapter. It is a housing
-- agency, not a landlord, but households turn it on per search area like one,
-- so it needs a row in the catalog (`ingest_listings()` refuses other sources).
-- It lets homes in every municipality of Stockholm county, and a few beside it.
-- A row with the same id or name is left as it is.
insert into public.landlord (id, name, municipality, municipalities, website)
select
	'bostadsformedlingen_stockholm',
	'Bostadsförmedlingen i Stockholm',
	'Stockholm',
	array[
		'Stockholm', 'Botkyrka', 'Danderyd', 'Ekerö', 'Haninge', 'Huddinge', 'Håbo', 'Järfälla',
		'Lidingö', 'Nacka', 'Norrtälje', 'Nykvarn', 'Nynäshamn', 'Salem', 'Sigtuna', 'Sollentuna',
		'Solna', 'Strängnäs', 'Sundbyberg', 'Södertälje', 'Tyresö', 'Täby', 'Upplands Väsby',
		'Upplands-Bro', 'Vallentuna', 'Vaxholm', 'Värmdö', 'Österåker'
	],
	'https://bostad.stockholm.se'
where not exists (
	select 1 from public.landlord l
	where l.id = 'bostadsformedlingen_stockholm'
		or lower(l.name) = lower('Bostadsförmedlingen i Stockholm')
);

-- The fetch reads which municipality an area's town is in. Hosted projects
-- already grant this by default; this makes sure of it everywhere.
grant select on public.town to service_role;
