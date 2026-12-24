-- Balder has an adapter (spec 5, issue #296) and needs a row in the catalog,
-- which `ingest_listings()` asks for. Its municipalities are those with a page
-- of their own on its site on 2026-12-24, vacancies or not.
-- A row with the same id or name is left as it is.
insert into public.landlord (id, name, municipality, municipalities, website)
select s.id, s.name, s.municipality, s.municipalities, s.website
from (
	values
		('balder', 'Balder', 'Stockholm', array[
			'Stockholm', 'Ale', 'Alingsås', 'Borlänge', 'Borås', 'Botkyrka', 'Falun', 'Gävle',
			'Göteborg', 'Haninge', 'Helsingborg', 'Huddinge', 'Järfälla', 'Karlstad', 'Kungsbacka', 'Kungälv',
			'Kävlinge', 'Lerum', 'Linköping', 'Lund', 'Malmö', 'Mariestad', 'Mölndal', 'Nacka',
			'Norrköping', 'Nykvarn', 'Nynäshamn', 'Skövde', 'Sollentuna', 'Sundbyberg', 'Sundsvall', 'Södertälje',
			'Trollhättan', 'Täby', 'Uddevalla', 'Upplands-Bro', 'Uppsala', 'Vänersborg', 'Västerås', 'Växjö',
			'Ängelholm', 'Åstorp'
		], 'https://www.balder.se/lediga-lagenheter')
) as s (id, name, municipality, municipalities, website)
where not exists (
	select 1 from public.landlord l where l.id = s.id or lower(l.name) = lower(s.name)
);
