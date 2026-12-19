-- Landlords seeded from Boio's public landlord directory (spec 5, 7.10).
--
-- Boio (boio.se) carries first-hand rentals from about 200 Swedish landlords,
-- and the app already fetches Boio for every search area by its name. So
-- these landlords need no adapter of their own: the catalog marks them with
-- their Boio page (`boio_slug`) and the app shows them as "fetched via Boio".
--
-- A landlord can let homes in many municipalities (Heimstaden, Victoriahem),
-- so `municipalities` lists them all (empty when only `municipality` is
-- known, as for landlords added by hand); `municipality` stays the main one.
--
-- Landlords already in the catalog keep their id, name and website. They are
-- matched by id or name, and get the Boio page and municipalities added.
--
-- The seed between BEGIN and END LANDLORDS is written by
-- scripts/landlords/build-seed.mjs; see that file to refresh it.
--
-- Additive: safe to apply while the current app runs.

alter table public.landlord
	add column municipalities text[] not null default '{}'
		check (cardinality(municipalities) <= 300),
	add column boio_slug text unique check (boio_slug ~ '^[a-z0-9-]{1,100}$');

comment on column public.landlord.municipalities is
	'Every municipality the landlord lets homes in, when known (else empty); municipality is the main one.';
comment on column public.landlord.boio_slug is
	'The landlord''s page on Boio (boio.se/hyra/hyresvard/<slug>): its homes come through Boio.';

create index landlord_municipalities_idx on public.landlord using gin (municipalities);

create temporary table landlord_seed (
	id text primary key,
	name text not null,
	municipality text not null,
	municipalities text[] not null,
	website text,
	boio_slug text not null
);

-- BEGIN LANDLORDS
insert into landlord_seed (id, name, municipality, municipalities, website, boio_slug) values
	('ab_bostader_i_boras', 'AB Bostäder i Borås', 'Borås', array['Borås'], null, 'bostader-boras'),
	('ab_hem', 'AB-hem', 'Lindesberg', array['Lindesberg', 'Ljusnarsberg', 'Sala', 'Laxå', 'Norberg', 'Sandviken', 'Söderhamn', 'Avesta', 'Hofors', 'Östhammar'], 'https://ab-hem.se', 'ab-hem'),
	('abk', 'ABK', 'Kristianstad', array['Kristianstad'], 'https://minasidor.abk.se', 'abk'),
	('aefab', 'Aefab', 'Ovanåker', array['Ovanåker'], 'https://minasidor.aefab.se', 'aefab'),
	('af_bostader', 'AF Bostäder', 'Lund', array['Lund'], 'https://afbostader.se', 'af-bostader'),
	('alber_fastigheter', 'Albèr Fastigheter', 'Säffle', array['Säffle', 'Kristinehamn', 'Karlstad'], 'https://minasidor.alber.se', 'alber'),
	('allbohus', 'Allbohus', 'Alvesta', array['Alvesta'], 'https://minasidor.allbohus.se', 'allbohus'),
	('almhults_bostader', 'Älmhults Bostäder', 'Älmhult', array['Älmhult'], 'https://almhultsbostader.se', 'almhults-bostader'),
	('amals_kommunfastigheter', 'Åmåls Kommunfastigheter', 'Åmål', array['Åmål'], 'https://akab.amal.se', 'amals-kommunfastigheter'),
	('ange_fastigheter', 'Ånge Fastigheter', 'Ånge', array['Ånge'], 'https://minasidor.afaange.se', 'ange-fastigheter'),
	('angelholmshem', 'Ängelholmshem', 'Ängelholm', array['Ängelholm'], null, 'angelholmshem'),
	('arjangs_bostad', 'Årjängs Bostad', 'Årjäng', array['Årjäng'], 'https://minasidor.arjangsbostad.se', 'arjangs-bostad'),
	('aroseken', 'Aroseken', 'Västerås', array['Västerås'], 'https://minasidor.aroseken.se', 'aroseken'),
	('arvidsjaurhem', 'Arvidsjaurhem', 'Arvidsjaur', array['Arvidsjaur'], 'https://arvidsjaurhem.se', 'arvidsjaurhem'),
	('arvika_fastighets_ab', 'Arvika Fastighets AB', 'Arvika', array['Arvika'], 'https://marknad.arvikafastighetsab.se', 'arvika-fastighets'),
	('askersunds_bostader', 'Askersunds Bostäder', 'Askersund', array['Askersund'], 'https://minasidor.xn--askersundsbostder-3qb.se', 'askersundsbostader-senior'),
	('asplunds_fastigheter', 'Asplunds Fastigheter', 'Örebro', array['Örebro', 'Kumla'], 'https://minasidor.asplunds.se', 'asplunds-fastigheter'),
	('barkehus', 'Bärkehus', 'Smedjebacken', array['Smedjebacken'], 'https://minasidor.barkehus.se', 'barkehus'),
	('bastadhem', 'Båstadhem', 'Båstad', array['Båstad'], 'https://bastadhem.se', 'bastadhem'),
	('bengtsforshus', 'Bengtsforshus', 'Bengtsfors', array['Bengtsfors'], 'https://minasidor.bengtsforshus.se', 'bengtsforshus'),
	('bergs_hyreshus', 'Bergs Hyreshus', 'Berg', array['Berg'], 'https://minasidor.bergshyreshus.se', 'bergs-hyreshus-senior'),
	('bjuvsbostader', 'Bjuvsbostäder', 'Bjuv', array['Bjuv'], 'https://bostad.bjuvsfastigheter.se', 'bjuvsbostader'),
	('bofast', 'Bofast', 'Ljungby', array['Ljungby', 'Svenljunga', 'Tranemo', 'Gislaved', 'Hylte', 'Värnamo', 'Falkenberg'], 'https://bofast.se', 'bofast'),
	('bollnas_bostader', 'Bollnäs Bostäder', 'Bollnäs', array['Bollnäs'], 'https://kundportal.bollnasbostader.se', 'bollnas-bostader'),
	('bostad_vasteras', 'Bostad Västerås', 'Västerås', array['Västerås', 'Enköping', 'Hallstahammar'], 'https://minasidor.bostadvasteras.se', 'bostad-vasteras'),
	('bostaden_umea', 'Bostaden Umeå', 'Umeå', array['Umeå'], null, 'bostaden-umea'),
	('bostader_i_lidkoping', 'Bostäder i Lidköping', 'Lidköping', array['Lidköping'], 'https://minasidor.bostaderlidkoping.se', 'bostader-lidkoping'),
	('botkyrkabyggen', 'Botkyrkabyggen', 'Botkyrka', array['Botkyrka'], 'https://botkyrkabyggen.se', 'botkyrkabyggen'),
	('botrygg', 'Botrygg', 'Örebro', array['Örebro', 'Göteborg', 'Linköping', 'Norrköping'], 'https://kundsidor.botrygg.se', 'botrygg'),
	('brannborn_fastigheter', 'Brännborn Fastigheter', 'Ängelholm', array['Ängelholm'], 'https://minasidor.brannbornfastigheter.se', 'brannborn-fastigheter'),
	('brinova', 'Brinova', 'Helsingborg', array['Helsingborg', 'Växjö', 'Hässleholm', 'Älmhult', 'Kristianstad', 'Malmö', 'Höganäs', 'Landskrona', 'Bromölla', 'Eslöv', 'Skurup', 'Karlskrona'], 'https://marknad.brinova.se', 'brinova'),
	('burlovs_bostader', 'Burlövs Bostäder', 'Burlöv', array['Burlöv'], null, 'burlovs-bostader'),
	('byggebo', 'Byggebo', 'Oskarshamn', array['Oskarshamn'], 'https://minasidor.byggebo.se', 'byggebo'),
	('byggvesta', 'ByggVesta', 'Huddinge', array['Huddinge', 'Uppsala', 'Stockholm', 'Malmö', 'Tyresö'], 'https://minasidor.byggvesta.se', 'byggvesta'),
	('ca_fastigheter', 'CA Fastigheter', 'Borås', array['Borås', 'Malmö', 'Växjö'], 'https://minasidor.cafastigheter.se', 'ca-fastigheter'),
	('centrumbostader', 'Centrumbostäder', 'Skara', array['Skara'], 'https://minasidor.centrumbostader.se', 'centrumbostader'),
	('degerforsbyggen', 'Degerforsbyggen', 'Degerfors', array['Degerfors'], 'https://minasidor.degerforsbyggen.se', 'degerforsbyggen-senior'),
	('derome_fastighet', 'Derome Fastighet', 'Varberg', array['Varberg', 'Malmö'], 'https://minasidor.deromefastighet.se', 'derome-fastighet'),
	('dios_fastigheter', 'Diös Fastigheter', 'Sundsvall', array['Sundsvall', 'Gävle', 'Skellefteå', 'Borlänge', 'Östersund'], 'https://minasidor.dios.se', 'dios-fastigheter'),
	('doroteahus', 'Doroteahus', 'Dorotea', array['Dorotea'], 'https://doroteahus.se', 'doroteahus'),
	('ebo_eslovs_bostads_ab', 'Ebo Eslövs Bostads AB', 'Eslöv', array['Eslöv'], 'https://ebo.se', 'ebo-eslov'),
	('eda_bostads_ab', 'Eda Bostads AB', 'Eda', array['Eda'], 'https://bostadsbolaget.eda.se', 'eda-bostads'),
	('eidar', 'Eidar', 'Trollhättan', array['Trollhättan'], 'https://minasidor.eidar.se', 'eidar-senior'),
	('eskilstuna_kommunfastigheter', 'Eskilstuna Kommunfastigheter', 'Eskilstuna', array['Eskilstuna'], 'https://kfast.se', 'eskilstuna-kommunfastigheter'),
	('essunga_fastigheter', 'Essunga Fastigheter', 'Essunga', array['Essunga'], 'https://minasidor.essungabostader.se', 'essunga-bostader-senior'),
	('fabo', 'Fabo', 'Falkenberg', array['Falkenberg'], 'https://minasidor.fabo.se', 'fabo'),
	('faxeholmen', 'Faxeholmen', 'Söderhamn', array['Söderhamn'], 'https://minasidor.faxeholmen.se', 'faxeholmen-senior'),
	('filipstadsbostader', 'Filipstadsbostäder', 'Filipstad', array['Filipstad'], 'https://filipstadsbostader.se', 'filipstadsbostader'),
	('finfast', 'Finfast', 'Örebro', array['Örebro'], 'https://minasidor.finfast.se', 'finfast'),
	('flens_bostads_ab', 'Flens Bostads AB', 'Flen', array['Flen'], 'https://minasidor.flensbostad.se', 'flens-bostads'),
	('forvaltaren', 'Förvaltaren', 'Sundbyberg', array['Sundbyberg'], 'https://forvaltaren.se', 'forvaltaren'),
	('gamla_byn', 'Gamla Byn', 'Avesta', array['Avesta'], 'https://minasidor.gamlabyn.se', 'gamla-byn'),
	('gavlegardarna', 'Gavlegårdarna', 'Gävle', array['Gävle'], null, 'gavlegardarna'),
	('gislavedshus', 'Gislavedshus', 'Gislaved', array['Gislaved'], 'https://minasidor.gislavedshus.se', 'gislavedshus'),
	('goingehem', 'Göingehem', 'Östra Göinge', array['Östra Göinge'], 'https://goingehem.se', 'goingehem'),
	('gotlandshem', 'Gotlandshem', 'Gotland', array['Gotland'], 'https://gotlandshem.se', 'gotlandshem'),
	('grums_hyresbostader', 'Grums Hyresbostäder', 'Grums', array['Grums'], 'https://minasidor.grumshyresbostaderab.se', 'grums-hyresbostader-trygghetsboende'),
	('hallbo', 'Hallbo', 'Hallsberg', array['Hallsberg'], 'https://hallbo.se', 'hallbo'),
	('hallstahem', 'Hallstahem', 'Hallstahammar', array['Hallstahammar'], 'https://minasidor.hallstahem.se', 'hallstahem'),
	('haninge_bostader', 'Haninge Bostäder', 'Haninge', array['Haninge'], 'https://minasidor.haningebostader.se', 'haninge-bostader'),
	('haparanda_bostader', 'Haparanda Bostäder', 'Haparanda', array['Haparanda'], 'https://minasidor.haparandabostader.se', 'haparanda-bostader'),
	('harjegardar', 'Härjegårdar', 'Härjedalen', array['Härjedalen'], 'https://harjegardar.se', 'harjegardar-student'),
	('harnosandshus', 'Härnösandshus', 'Härnösand', array['Härnösand'], 'https://marknad.harnosandshus.se', 'harnosandshus'),
	('hebygardar', 'Hebygårdar', 'Heby', array['Heby'], 'https://hebygardar.se', 'hebygardar'),
	('hedemorabostader', 'Hedemorabostäder', 'Hedemora', array['Hedemora'], 'https://minasidor.hedemorabostader.se', 'hedemorabostader'),
	('heimstaden', 'Heimstaden', 'Katrineholm', array['Katrineholm', 'Eskilstuna', 'Malmö', 'Norrköping', 'Gävle', 'Landskrona', 'Sandviken', 'Ystad', 'Ljungby', 'Trelleborg', 'Lund', 'Vetlanda', 'Helsingborg', 'Strängnäs', 'Växjö', 'Skellefteå', 'Falköping', 'Luleå', 'Värnamo', 'Linköping', 'Täby', 'Uppsala', 'Upplands-Bro', 'Haninge', 'Jönköping', 'Karlskrona', 'Stockholm', 'Umeå', 'Vaxholm', 'Örebro'], 'https://heimstaden.com', 'heimstaden'),
	('helsingborgshem', 'Helsingborgshem', 'Helsingborg', array['Helsingborg'], 'https://helsingborgshem.se', 'helsingborgshem'),
	('herbo', 'Herbo', 'Herrljunga', array['Herrljunga'], 'https://bostad.herbo.se', 'herbo'),
	('hfab', 'HFAB', 'Halmstad', array['Halmstad'], 'https://hfab.se', 'hfab'),
	('hoforshus', 'Hoforshus', 'Hofors', array['Hofors'], 'https://minasidor.hoforshus.se', 'hoforshus'),
	('hoganashem', 'Höganäshem', 'Höganäs', array['Höganäs'], 'https://hoganashem.se', 'hoganashem'),
	('hogsby_bostads_ab', 'Högsby Bostads AB', 'Högsby', array['Högsby'], 'https://hogsbybostad.se', 'hogsby-bostad'),
	('hudiksvallsbostader', 'Hudiksvallsbostäder', 'Hudiksvall', array['Hudiksvall'], 'https://gladahudikhem.se', 'hudiksvallsbostader'),
	('hultsfreds_bostader', 'Hultsfreds Bostäder', 'Hultsfred', array['Hultsfred'], 'https://minasidor.hultsfredsbostader.se', 'hultsfreds-bostader'),
	('hyltebostader', 'Hyltebostäder', 'Hylte', array['Hylte'], 'https://hyltebostader.se', 'hyltebostader'),
	('hyreshuset_katrineholm', 'Hyreshuset Katrineholm', 'Katrineholm', array['Katrineholm'], 'https://marknad.hyreshusetkatrineholm.se', 'hyreshuset-katrineholm'),
	('ivar_kjellberg', 'Ivar Kjellberg', 'Göteborg', array['Göteborg', 'Kungsbacka'], 'https://bostad.kjellberg.se', 'ivar-kjellberg'),
	('jefast', 'Jefast', 'Helsingborg', array['Helsingborg'], 'https://jefast.se', 'jefast'),
	('junehem', 'Junehem', 'Jönköping', array['Jönköping'], 'https://junehem.se', 'junehem'),
	('k_fastigheter', 'K-Fastigheter', 'Gävle', array['Gävle', 'Strängnäs', 'Västerås', 'Nyköping', 'Vänersborg', 'Göteborg', 'Örebro', 'Kristianstad'], 'https://k-fastigheter.se', 'k-fastigheter'),
	('k2a', 'K2A', 'Enköping', array['Enköping', 'Haninge', 'Växjö', 'Västerås', 'Örebro', 'Gävle', 'Eskilstuna', 'Knivsta', 'Linköping', 'Norrtälje'], 'https://minasidor.k2a.se', 'k2a-senior'),
	('kalixbo', 'Kalixbo', 'Kalix', array['Kalix'], 'https://minasidor.kalixbo.se', 'kalixbo'),
	('karlskogahem', 'Karlskogahem', 'Karlskoga', array['Karlskoga'], 'https://minasidor.karlskogahem.se', 'karlskogahem'),
	('karlskronahem', 'Karlskronahem', 'Karlskrona', array['Karlskrona'], 'https://marknad.karlskronahem.se', 'karlskronahem'),
	('karlstads_bostads_ab', 'Karlstads Bostads AB', 'Karlstad', array['Karlstad'], 'https://minasidor.kbab.se', 'karlstads-bostads'),
	('kfab', 'KFAB', 'Katrineholm', array['Katrineholm'], 'https://minasidor.kfab.se', 'kfab'),
	('kfab_kungsor', 'KFAB Kungsör', 'Kungsör', array['Kungsör'], 'https://minasidor.kfab.kungsor.se', 'kfab-kungsor'),
	('kilsbostader', 'Kilsbostäder', 'Kil', array['Kil'], 'https://minasidor.kilsbostader.se', 'kilsbostader'),
	('kindahus', 'Kindahus', 'Kinda', array['Kinda'], 'https://minasidor.kindahus.se', 'kindahus'),
	('kopings_bostader', 'Köpings Bostäder', 'Köping', array['Köping'], 'https://minasidor.kbab.koping.se', 'kopings-bostader'),
	('kopparstaden', 'Kopparstaden', 'Falun', array['Falun'], 'https://minasidor.kopparstaden.se', 'kopparstaden-senior'),
	('krambo', 'Krambo', 'Kramfors', array['Kramfors'], 'https://krambo.se', 'krambo'),
	('krokomsbostader', 'Krokomsbostäder', 'Krokom', array['Krokom'], 'https://minasidor.krokomsbostader.se', 'krokomsbostader-senior'),
	('kumla_bostader', 'Kumla Bostäder', 'Kumla', array['Kumla'], 'https://minasidor.kumlabostader.se', 'kumla-bostader'),
	('kungsvaningen', 'Kungsvåningen', 'Botkyrka', array['Botkyrka', 'Nacka', 'Eskilstuna'], 'https://bostad.kungsvaningen.se', 'kungsvaningen'),
	('kustbostader', 'Kustbostäder', 'Oxelösund', array['Oxelösund'], 'https://minasidor.kustbostader.se', 'kustbostader'),
	('laholmshem', 'Laholmshem', 'Laholm', array['Laholm'], 'https://laholmshem.se', 'laholmshem'),
	('landskronahem', 'Landskronahem', 'Landskrona', array['Landskrona'], 'https://minasidor.landskronahem.se', 'landskronahem'),
	('laxahem', 'Laxåhem', 'Laxå', array['Laxå'], 'https://minasidor.laxahem.se', 'laxahem'),
	('lecab_fastigheter', 'Lecab Fastigheter', 'Karlstad', array['Karlstad'], 'https://minasidor.lecabfastigheter.se', 'lecab-fastigheter'),
	('lekebergsbostader', 'LekebergsBostäder', 'Lekeberg', array['Lekeberg'], 'https://lekebergsbostader.se', 'lekebergsbostader'),
	('leny_fastighets_ab', 'Leny Fastighets AB', 'Ystad', array['Ystad', 'Hörby'], 'https://minasidor.leny.se', 'leny-fastighets'),
	('lerstenen', 'Lerstenen', 'Umeå', array['Umeå'], 'https://lerstenen.se', 'lerstenen'),
	('lg_soderberg_fastigheter', 'LG Söderberg Fastigheter', 'Örebro', array['Örebro'], null, 'soderberg-fastigheter'),
	('lindbacks', 'Lindbäcks', 'Piteå', array['Piteå', 'Boden'], 'https://minasidor.lindbacksfastigheter.se', 'lindbacks'),
	('lindesbergs_bostader', 'Lindesbergs Bostäder', 'Lindesberg', array['Lindesberg'], 'https://minasidor.libo.se', 'lindesbergs-bostader-senior'),
	('ljungbybostader', 'Ljungbybostäder', 'Ljungby', array['Ljungby'], 'https://kundservice.ljungbybostader.se', 'ljungbybostader'),
	('ljusdalshem', 'Ljusdalshem', 'Ljusdal', array['Ljusdal'], 'https://ljusdalshem.se', 'ljusdalshem'),
	('lkab_fastigheter', 'LKAB Fastigheter', 'Kiruna', array['Kiruna'], 'https://minasidor.lkabfastigheter.se', 'lkab-fastigheter'),
	('lkf', 'LKF', 'Lund', array['Lund'], 'https://lkf.se', 'lkf-lund'),
	('ludvikahem', 'LudvikaHem', 'Ludvika', array['Ludvika'], 'https://minasidor.ludvikahem.se', 'ludvikahem'),
	('lulebo', 'Lulebo', 'Luleå', array['Luleå'], 'https://lulebo.se', 'lulebo'),
	('lundbergs_fastigheter', 'Lundbergs Fastigheter', 'Norrköping', array['Norrköping', 'Södertälje', 'Eskilstuna', 'Örebro', 'Jönköping', 'Karlstad', 'Linköping'], 'https://lundbergsfastigheter.se', 'lundbergs-fastigheter'),
	('lycksele_bostader', 'Lycksele Bostäder', 'Lycksele', array['Lycksele'], 'https://lyckselebostader.se', 'lycksele-bostader'),
	('lysekils_bostader', 'Lysekils Bostäder', 'Lysekil', array['Lysekil'], 'https://lysekilsbostader.se', 'lysekils-bostader'),
	('malabostaden', 'Malåbostaden', 'Malå', array['Malå'], 'https://malabostaden.se', 'malabostaden'),
	('malungshem', 'Malungshem', 'Malung-Sälen', array['Malung-Sälen'], 'https://minasidor.malungshem.se', 'malungshem'),
	('mannersons', 'Mannersons', 'Norrköping', array['Norrköping', 'Motala'], 'https://minasidor.mannersons.se', 'mannersons'),
	('mariehus', 'Mariehus', 'Mariestad', array['Mariestad'], 'https://minasidor.mariehus.se', 'mariehus'),
	('marks_bostads_ab', 'Marks Bostads AB', 'Mark', array['Mark'], 'https://minasidor.marksbostadsab.se', 'marks-bostads'),
	('matarengihem', 'Matarengihem', 'Övertorneå', array['Övertorneå'], 'https://matarengihem-arena.vitec.net', 'matarengihem'),
	('melleruds_bostader', 'Melleruds Bostäder', 'Mellerud', array['Mellerud'], 'https://marknad.mellbo.se', 'mellerudsbostader'),
	('mimer', 'Mimer', 'Västerås', array['Västerås'], 'https://mimer.nu', 'mimer'),
	('mitthem', 'Mitthem', 'Sundsvall', array['Sundsvall'], 'https://mitthem.se', 'mitthem'),
	('mkb_fastighets_ab', 'MKB', 'Malmö', array['Malmö'], 'https://mkbfastighet.se', 'mkb'),
	('monsteras_bostader', 'Mönsterås Bostäder', 'Mönsterås', array['Mönsterås'], 'https://minasidor.monsterasbostader.se', 'monsteras-bostader-senior'),
	('morbylanga_bostads_ab', 'Mörbylånga Bostads AB', 'Mörbylånga', array['Mörbylånga'], 'https://minasidor.mbab.se', 'morbylanga-bostads'),
	('norabostader', 'Norabostäder', 'Nora', array['Nora'], 'https://minasidor.norabostader.se', 'norabostader-senior'),
	('nordanstigs_bostader', 'Nordanstigs Bostäder', 'Nordanstig', array['Nordanstig'], 'https://nordanstigsbostader.se', 'nordanstigs-bostader'),
	('nordmalingshus', 'Nordmalingshus', 'Nordmaling', array['Nordmaling'], 'https://minasidor.nordmalingshus.se', 'nordmalingshus-senior'),
	('noren_fastigheter', 'Norén Fastigheter', 'Hässleholm', array['Hässleholm'], 'https://minasidor.norenfastigheter.se', 'noren-fastigheter'),
	('nvk', 'NVK', 'Norberg', array['Norberg'], 'https://minasidor.nvk.fagersta.se', 'nvk-norberg'),
	('nykopingshem', 'Nyköpingshem', 'Nyköping', array['Nyköping'], 'https://nykopingshem.se', 'nykopingshem'),
	('nynashamnsbostader', 'Nynäshamnsbostäder', 'Nynäshamn', array['Nynäshamn'], 'https://minasidor.nynasbo.se', 'nynashamnsbostader'),
	('olofstromshus', 'Olofströmshus', 'Olofström', array['Olofström'], 'https://minasidor.olofstromshus.se', 'olofstromshus'),
	('orsabostader', 'Orsabostäder', 'Orsa', array['Orsa'], 'https://orsabostader-arena.vitec.net', 'orsabostader'),
	('ostersundshem', 'Östersundshem', 'Östersund', array['Östersund'], 'https://minasidor.ostersundshem.se', 'ostersundshem-trygghetsboende'),
	('pajala_bostader', 'Pajala Bostäder', 'Pajala', array['Pajala'], 'https://minasidor.pajalabostader.se', 'pajala-bostader-student'),
	('pitebo', 'Pitebo', 'Piteå', array['Piteå'], 'https://minasidor.pitebo.se', 'pitebo-senior'),
	('platen', 'Platen', 'Motala', array['Motala'], 'https://kundportalen.platen.se', 'platen'),
	('ragnfast', 'Ragnfast', 'Örebro', array['Örebro'], 'https://minasidor.ragnfast.se', 'ragnfast'),
	('robert_dicksons_stiftelse', 'Robert Dicksons stiftelse', 'Göteborg', array['Göteborg'], 'https://robertdicksons.se', 'robert-dicksons-stiftelse'),
	('safflebostader', 'Säfflebostäder', 'Säffle', array['Säffle'], 'https://minasidor.safflebostader.se', 'safflebostader'),
	('sakofall', 'Sakofall', 'Enköping', array['Enköping', 'Arboga', 'Ludvika', 'Borlänge', 'Falun'], 'https://minasidor.sakofall.se', 'sakofall'),
	('salabostader', 'Salabostäder', 'Sala', array['Sala'], 'https://marknad.salabostader.se', 'salabostader'),
	('sandvikenhus', 'Sandvikenhus', 'Sandviken', array['Sandviken'], 'https://minasidor.sandvikenhus.se', 'sandvikenhus'),
	('savebo', 'Sävebo', 'Sävsjö', array['Sävsjö'], 'https://savebo.se', 'savebo'),
	('sbf_bostad', 'SBF Bostad', 'Hörby', array['Hörby', 'Tranås', 'Helsingborg', 'Laholm', 'Malmö', 'Staffanstorp', 'Trelleborg', 'Borgholm', 'Borås', 'Kalmar', 'Osby', 'Skellefteå', 'Karlskrona', 'Luleå', 'Värnamo'], 'https://minasidor.sbfbostad.se', 'sbf-bostad'),
	('sbs_studentbostader', 'SBS Studentbostäder', 'Karlstad', array['Karlstad', 'Norrköping', 'Stockholm', 'Malmö', 'Örebro', 'Växjö'], 'https://sbsstudent.se', 'sbs-student'),
	('severinssons', 'Severinssons', 'Trollhättan', array['Trollhättan'], 'https://severinssons.se', 'severinssons'),
	('simrishamns_bostader', 'Simrishamns Bostäder', 'Simrishamn', array['Simrishamn'], 'https://simrishamnsbostader.se', 'simrishamnshem'),
	('skb', 'SKB', 'Stockholm', array['Stockholm', 'Tyresö'], 'https://skb.org', 'skb'),
	('skebo', 'Skebo', 'Skellefteå', array['Skellefteå'], 'https://skebo.se', 'skebo-student'),
	('skovdebostader', 'Skövdebostäder', 'Skövde', array['Skövde'], 'https://skovdebostader.se', 'skovdebostader'),
	('solatum', 'Solatum', 'Sollefteå', array['Sollefteå'], 'https://minasidor.solatum.se', 'solatum'),
	('solvesborgshem', 'Sölvesborgshem', 'Sölvesborg', array['Sölvesborg'], 'https://minasidor.solvesborgshem.se', 'solvesborgshem'),
	('sotenasbostader', 'Sotenäsbostäder', 'Sotenäs', array['Sotenäs'], 'https://sotenasbostader.se', 'sotenasbostader'),
	('sssb', 'SSSB', 'Stockholm', array['Stockholm', 'Solna'], 'https://minasidor.sssb.se', 'sssb'),
	('stadsbostader', 'Stadsbostäder', 'Malmö', array['Malmö', 'Lund'], 'https://stadsbostader.se', 'stadsbostader'),
	('stiftelsen_karlstadshus', 'Stiftelsen Karlstadshus', 'Karlstad', array['Karlstad'], 'https://stiftelsen-karlstadshus.se', 'stiftelsen-karlstadshus'),
	('strangnas_bostader', 'Strängnäs Bostäder', 'Strängnäs', array['Strängnäs'], 'https://minasidor.strangnasbostadsab.se', 'strangnas-bostader'),
	('stromstadsbyggen', 'Strömstadsbyggen', 'Strömstad', array['Strömstad'], 'https://minasidor.stromstadsbyggen.se', 'stromstadsbyggen'),
	('stromsunds_hyresbostader', 'Strömsunds Hyresbostäder', 'Strömsund', array['Strömsund'], 'https://bostad.stromsundshyresbostader.se', 'stromsunds-hyresbostader'),
	('stubo', 'Stubo', 'Ulricehamn', array['Ulricehamn'], 'https://stubo.se', 'stubo'),
	('studentbostader_i_jonkoping', 'Studentbostäder i Jönköping', 'Jönköping', array['Jönköping'], 'https://studbo.se', 'studentbostad-jonkoping'),
	('svalovsbostader', 'Svalövsbostäder', 'Svalöv', array['Svalöv'], 'https://svalovsbostader-arena.vitec.net', 'svalovsbostader'),
	('tidaholms_bostads_ab', 'Tidaholms Bostads AB', 'Tidaholm', array['Tidaholm'], 'https://tbab.se', 'tbab-tidaholm'),
	('tierpsbyggen', 'Tierpsbyggen', 'Tierp', array['Tierp'], 'https://tierpsbyggen.se', 'tierpsbyggen'),
	('timrabo', 'Timrabo', 'Timrå', array['Timrå'], 'https://minasidor.timrabo.se', 'timrabo-senior'),
	('torebodabostader', 'Törebodabostäder', 'Töreboda', array['Töreboda'], 'https://minasidor.torebo.nu', 'torebodabostader'),
	('torsas_bostader', 'Torsås Bostäder', 'Torsås', array['Torsås'], 'https://torsasbostader.com', 'torsas-bostader'),
	('torsby_bostader', 'Torsby Bostäder', 'Torsby', array['Torsby'], 'https://torsbybostader.se', 'torsby-bostader'),
	('tranemobostader', 'Tranemobostäder', 'Tranemo', array['Tranemo'], 'https://minasidor.tranemobostader.se', 'tranemobostader'),
	('treklovern', 'Treklövern', 'Klippan', array['Klippan'], 'https://treklovern.se', 'treklovern'),
	('trelleborgshem', 'Trelleborgshem', 'Trelleborg', array['Trelleborg'], 'https://trelleborgshem.se', 'trelleborgshem'),
	('trianon', 'Trianon', 'Malmö', array['Malmö', 'Osby', 'Landskrona', 'Burlöv'], 'https://minasidor.trianon.se', 'trianon'),
	('tunabyggen', 'Tunabyggen', 'Borlänge', array['Borlänge'], 'https://mina-sidor.tunabyggen.se', 'tunabyggen'),
	('umluspen', 'Umluspen', 'Storuman', array['Storuman'], 'https://umluspen.se', 'umluspen'),
	('uppvidingehus', 'Uppvidingehus', 'Uppvidinge', array['Uppvidinge'], 'https://uppvidingehus.se', 'uppvidingehus'),
	('vadstena_fastighets_ab', 'Vadstena Fastighets AB', 'Vadstena', array['Vadstena'], 'https://minasidor.vfab.se', 'vadstena-fastighets'),
	('vallonbygden', 'Vallonbygden', 'Finspång', array['Finspång'], 'https://vallonbygden.se', 'vallonbygden'),
	('vanersborgsbostader', 'Vänersborgsbostäder', 'Vänersborg', array['Vänersborg'], 'https://minasidor.vanersborgsbostader.se', 'vanersborgsbostader'),
	('vannas_fastigheter', 'Vännäs Fastigheter', 'Vännäs', array['Vännäs'], 'https://vannasfastigheter.se', 'vannas-fastigheter'),
	('vansbrohem', 'Vansbrohem', 'Vansbro', array['Vansbro'], 'https://vansbrohem.se', 'vansbrohem'),
	('vargarda_bostader', 'Vårgårda Bostäder', 'Vårgårda', array['Vårgårda'], 'https://vargardabostader.se', 'vargarda-bostader'),
	('vasbyhem', 'Väsbyhem', 'Upplands Väsby', array['Upplands Väsby'], 'https://vasbyhem.se', 'vasbyhem'),
	('vasterviks_bostader', 'Västerviks Bostäder', 'Västervik', array['Västervik'], 'https://minasidor.bostadsbolaget.vastervik.se', 'vasterviks-bostader'),
	('vatterhem', 'Vätterhem', 'Jönköping', array['Jönköping'], 'https://minasidor.vatterhem.se', 'vatterhem'),
	('victoriahem', 'Victoriahem', 'Eskilstuna', array['Eskilstuna', 'Norrköping', 'Södertälje', 'Malmö', 'Tranås', 'Borås', 'Linköping', 'Nyköping', 'Markaryd', 'Västerås', 'Köping', 'Göteborg', 'Arboga', 'Karlskrona', 'Katrineholm', 'Örebro', 'Växjö', 'Landskrona', 'Trelleborg', 'Kristianstad', 'Haninge', 'Strängnäs', 'Stockholm', 'Mölndal', 'Nynäshamn'], 'https://minasidor.victoriahem.se', 'victoriahem'),
	('vidingehem', 'Vidingehem', 'Växjö', array['Växjö'], 'https://minasidor.vidingehem.se', 'vidingehem'),
	('vilhelmina_bostader', 'Vilhelmina Bostäder', 'Vilhelmina', array['Vilhelmina'], 'https://vibo.se', 'vibo'),
	('vimarhem', 'Vimarhem', 'Vimmerby', array['Vimmerby'], 'https://minasidor.vimarhem.se', 'vimarhem'),
	('vs_hus', 'VS Hus', 'Fagersta', array['Fagersta', 'Västerås', 'Norberg'], 'https://vs-hus.se', 'vs-hus'),
	('wahlin_fastigheter', 'Wåhlin Fastigheter', 'Sundbyberg', array['Sundbyberg'], 'https://wahlinfastigheter.se', 'wahlin-fastigheter'),
	('wennergrens', 'Wennergrens', 'Hjo', array['Hjo', 'Karlsborg'], 'https://minasidor.wennergrens.se', 'wennergrens-senior'),
	('witalabostader', 'Witalabostäder', 'Vetlanda', array['Vetlanda'], 'https://minasidor.witalabostader.se', 'witalabostader');
-- END LANDLORDS

-- Landlords already in the catalog: add the Boio page and municipalities.
update public.landlord l
set
	boio_slug = s.boio_slug,
	municipalities = array(
		select distinct m from unnest(l.municipalities || s.municipalities) as m order by m
	)
from landlord_seed s
where l.boio_slug is null
	and (l.id = s.id or lower(l.name) = lower(s.name))
	and not exists (select 1 from public.landlord o where o.boio_slug = s.boio_slug);

-- New landlords.
insert into public.landlord (id, name, municipality, municipalities, website, boio_slug)
select s.id, s.name, s.municipality, s.municipalities, s.website, s.boio_slug
from landlord_seed s
where not exists (
	select 1 from public.landlord l
	where l.id = s.id or lower(l.name) = lower(s.name) or l.boio_slug = s.boio_slug
);

drop table landlord_seed;
