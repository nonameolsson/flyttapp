-- Telge Bostäder, Sollentunahem and Sveafastigheter have adapters (spec 5,
-- issue #294) and need rows in the catalog, which `ingest_listings()` asks for.
-- Sveafastigheter's municipalities are those it had vacancies in on 2026-12-24.
-- A row with the same id or name is left as it is.
insert into public.landlord (id, name, municipality, municipalities, website)
select s.id, s.name, s.municipality, s.municipalities, s.website
from (
	values
		('telge_bostader', 'Telge Bostäder', 'Södertälje', array['Södertälje'], 'https://www.telge.se/bostader/'),
		('sollentunahem', 'Sollentunahem', 'Sollentuna', array['Sollentuna'], 'https://www.sollentunahem.se'),
		('sveafastigheter', 'Sveafastigheter', 'Stockholm', array[
			'Stockholm', 'Borlänge', 'Borås', 'Eskilstuna', 'Falköping', 'Falun', 'Gotland',
			'Gävle', 'Göteborg', 'Halmstad', 'Haninge', 'Helsingborg', 'Håbo', 'Höganäs',
			'Jönköping', 'Karlshamn', 'Karlstad', 'Kävlinge', 'Landskrona', 'Linköping', 'Ludvika',
			'Malmö', 'Motala', 'Nacka', 'Norrtälje', 'Nybro', 'Nykvarn', 'Nyköping',
			'Olofström', 'Orsa', 'Oskarshamn', 'Ronneby', 'Skellefteå', 'Skövde', 'Smedjebacken',
			'Strängnäs', 'Sundsvall', 'Svalöv', 'Söderhamn', 'Södertälje', 'Tierp', 'Tranås',
			'Trelleborg', 'Trollhättan', 'Uddevalla', 'Ulricehamn', 'Umeå', 'Vaggeryd', 'Västervik',
			'Västerås', 'Växjö', 'Östersund'
		], 'https://sveafastigheter.se')
) as s (id, name, municipality, municipalities, website)
where not exists (
	select 1 from public.landlord l where l.id = s.id or lower(l.name) = lower(s.name)
);
