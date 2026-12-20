#!/usr/bin/env node
// Builds the list of Swedish places that the search area picker offers (spec
// 7.10) and writes it into a migration, between the lines
// "-- BEGIN TOWNS" and "-- END TOWNS".
//
// Sources, all open data:
// - Places, coordinates and population: GeoNames' export for Sweden (SE.zip,
//   https://download.geonames.org/export/dump/, CC BY 4.0), every populated
//   place (feature class P).
// - Each place's municipality: the admin2 code in the same file, which is
//   SCB's municipality code.
// - Municipality and county names for those codes: SCB's municipality codes,
//   through the npm package kommunkoder.
//
// What is left out: parts of a city (feature code PPLX: Gamla Stan, Vasastan),
// places without a name or a position inside Sweden, places whose municipality
// GeoNames does not give and no named place within 3 km does, and duplicates:
// a place under 1,000 inhabitants with the same name in the same municipality
// as a bigger one within 2 km (GeoNames lists many hamlets twice).
//
// Usage:
//   npm i --prefix /tmp/towns-src kommunkoder@1.1.1
//   curl -o /tmp/SE.zip https://download.geonames.org/export/dump/SE.zip && unzip -d /tmp /tmp/SE.zip SE.txt
//   node scripts/towns/build-seed.mjs /tmp/towns-src /tmp/SE.txt supabase/migrations/<towns migration>.sql
//
// The package is not a dependency of the app: the town list lives in the
// database, so this only runs when the list is refreshed. The migration
// upserts by GeoNames id, so a refresh keeps the ids that search areas point
// at (search_area.town_id).

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [sourceDir, geonamesFile, migration] = process.argv.slice(2);
if (!sourceDir || !geonamesFile || !migration) {
	console.error(
		'Usage: node scripts/towns/build-seed.mjs <dir with node_modules> <SE.txt> <migration.sql>'
	);
	process.exit(1);
}

const require = createRequire(join(sourceDir, 'package.json'));
const municipalities = require('kommunkoder/data.json');
const byCode = new Map(municipalities.map((m) => [m.code, m]));

/** Places whose GeoNames name is not the Swedish one, by GeoNames id. */
const NAME_FIXES = {
	2711537: 'Göteborg'
};

/** Places this close (in degrees) to a place with a municipality borrow it. */
const NEIGHBOUR_DEGREES = 0.03;
/** Places this close (in degrees) with the same name and municipality are one. */
const DUPLICATE_DEGREES = 0.02;
/** From this population a place is always kept, as the earlier list had it. */
const ALWAYS_KEEP = 1000;

// GeoNames columns: id, name, asciiname, alternatenames, lat, lng, feature
// class, feature code, country, cc2, admin1, admin2, admin3, admin4,
// population.
const places = readFileSync(geonamesFile, 'utf8')
	.split('\n')
	.filter(Boolean)
	.map((line) => line.split('\t'))
	.filter((c) => c[6] === 'P' && c[8] === 'SE' && c[7] !== 'PPLX')
	.map((c) => ({
		id: Number(c[0]),
		name: NAME_FIXES[c[0]] ?? c[1].trim(),
		lat: Number(c[4]),
		lng: Number(c[5]),
		code: c[11],
		population: Number(c[14]) || 0
	}))
	.filter(
		(p) =>
			p.name &&
			Number.isFinite(p.lat) &&
			Number.isFinite(p.lng) &&
			p.lat >= 55 &&
			p.lat <= 70 &&
			p.lng >= 10 &&
			p.lng <= 25
	);

const unknownCodes = new Set(
	places.filter((p) => p.code && !byCode.has(p.code)).map((p) => p.code)
);
if (unknownCodes.size) {
	throw new Error(`Municipality codes without a name: ${[...unknownCodes].join(', ')}`);
}

// A place without a municipality takes the one of the nearest place that has
// one, when that is within NEIGHBOUR_DEGREES.
const coded = places.filter((p) => p.code);
let borrowed = 0;
let noMunicipality = 0;
const withMunicipality = [];
for (const p of places) {
	if (!p.code) {
		let best = null;
		let bestDistance = NEIGHBOUR_DEGREES;
		for (const c of coded) {
			if (Math.abs(c.lat - p.lat) > NEIGHBOUR_DEGREES) continue;
			const d = Math.hypot(c.lat - p.lat, (c.lng - p.lng) * Math.cos((p.lat * Math.PI) / 180));
			if (d < bestDistance) [best, bestDistance] = [c, d];
		}
		if (!best) {
			noMunicipality++;
			continue;
		}
		p.code = best.code;
		borrowed++;
	}
	withMunicipality.push(p);
}

// Biggest first, so a hamlet that repeats a bigger place is the one dropped.
withMunicipality.sort((a, b) => b.population - a.population || a.id - b.id);
const kept = new Map();
let duplicates = 0;
for (const p of withMunicipality) {
	const key = `${p.code}|${p.name.toLowerCase()}`;
	const same = kept.get(key) ?? [];
	const repeats =
		p.population < ALWAYS_KEEP &&
		same.some((k) => Math.hypot(k.lat - p.lat, k.lng - p.lng) < DUPLICATE_DEGREES);
	if (repeats) {
		duplicates++;
		continue;
	}
	same.push(p);
	kept.set(key, same);
}

const towns = [...kept.values()]
	.flat()
	.map((p) => {
		const municipality = byCode.get(p.code);
		return {
			id: p.id,
			name: p.name,
			municipality: municipality.municipality,
			county: municipality.county,
			lat: p.lat,
			lng: p.lng,
			population: p.population
		};
	})
	.sort((a, b) => a.name.localeCompare(b.name, 'sv') || a.id - b.id);

const text = (value) => `'${value.replaceAll("'", "''")}'`;
const rows = towns.map(
	(t) =>
		`\t(${t.id}, ${text(t.name)}, ${text(t.municipality)}, ${text(t.county)}, ${t.lat}, ${t.lng}, ${t.population})`
);

// One statement per 1,000 rows keeps each below a few hundred kilobytes.
const CHUNK = 1000;
const statements = [];
for (let i = 0; i < rows.length; i += CHUNK) {
	statements.push(
		[
			'insert into public.town (id, name, municipality, county, lat, lng, population) values',
			rows.slice(i, i + CHUNK).join(',\n'),
			'on conflict (id) do update set',
			'\tname = excluded.name, municipality = excluded.municipality, county = excluded.county,',
			'\tlat = excluded.lat, lng = excluded.lng, population = excluded.population;'
		].join('\n')
	);
}
const seed = [
	`-- ${towns.length} places. Generated by scripts/towns/build-seed.mjs; do not edit by hand.`,
	statements.join('\n\n')
].join('\n');

const sql = readFileSync(migration, 'utf8');
const updated = sql.replace(
	/-- BEGIN TOWNS\n[\s\S]*?-- END TOWNS/,
	() => `-- BEGIN TOWNS\n${seed}\n-- END TOWNS`
);
if (updated === sql && !sql.includes(seed)) {
	console.error(`${migration} has no "-- BEGIN TOWNS" / "-- END TOWNS" lines`);
	process.exit(1);
}
writeFileSync(migration, updated);
console.log(
	`Wrote ${towns.length} places to ${migration} ` +
		`(${borrowed} took a neighbour's municipality, ${noMunicipality} had none, ${duplicates} were duplicates)`
);
