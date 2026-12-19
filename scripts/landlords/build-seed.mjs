#!/usr/bin/env node
// Builds the landlord catalog's seed (spec 7.10) from Boio's public landlord
// directory (https://boio.se/hyra/hyresvard) and writes it into a migration,
// between the lines "-- BEGIN LANDLORDS" and "-- END LANDLORDS".
//
// Boio's robots.txt allows these pages. The cloud sandbox cannot reach Boio,
// so the directory is read in a browser: open https://boio.se, paste
// scripts/landlords/collect.mjs into the console, wait about four minutes
// (one page a second), then run `copy(JSON.stringify(window.__landlords))`
// and save the clipboard as scripts/landlords/boio-landlords.json.
//
// Each Boio town is matched to a municipality through the town table's seed
// (the towns migration): a town or district by its name, else a municipality
// by its own name. Towns that match nothing are left out and reported.
//
// Usage:
//   node scripts/landlords/build-seed.mjs scripts/landlords/boio-landlords.json \
//     supabase/migrations/<towns migration>.sql supabase/migrations/<landlord migration>.sql

import { readFileSync, writeFileSync } from 'node:fs';

const [dataFile, townsMigration, migration] = process.argv.slice(2);
if (!dataFile || !townsMigration || !migration) {
	console.error(
		'Usage: node scripts/landlords/build-seed.mjs <boio-landlords.json> <towns.sql> <migration.sql>'
	);
	process.exit(1);
}

/** Boio landlords already in the catalog under another id: Boio slug -> catalog id. */
const ALIASES = {
	mkb: 'mkb_fastighets_ab'
};

/** Boio towns and districts too small for the town list: Boio slug -> municipality. */
const TOWN_FIXES = {
	backe: 'Strömsund',
	brandbergen: 'Haninge',
	burseryd: 'Gislaved',
	grimsas: 'Tranemo',
	gullringen: 'Vimmerby',
	harmanger: 'Nordanstig',
	hoting: 'Strömsund',
	limhamn: 'Malmö',
	lovanger: 'Skellefteå',
	ramsele: 'Sollefteå',
	spanga: 'Stockholm',
	stensele: 'Storuman',
	stromsbruk: 'Nordanstig',
	svenstavik: 'Berg',
	syssleback: 'Torsby',
	torpsbruk: 'Alvesta',
	unnaryd: 'Hylte',
	vasterhaninge: 'Haninge',
	vikmanshyttan: 'Hedemora'
};

/**
 * Landlords with no homes on Boio right now, so no towns: Boio slug ->
 * municipality, where the landlord is the municipality's own company.
 */
const LANDLORD_FIXES = {
	barkehus: 'Smedjebacken',
	'degerforsbyggen-senior': 'Degerfors',
	'essunga-bostader-senior': 'Essunga',
	'krokomsbostader-senior': 'Krokom',
	lekebergsbostader: 'Lekeberg',
	'marks-bostads': 'Mark',
	'morbylanga-bostads': 'Mörbylånga',
	'norabostader-senior': 'Nora',
	'nordmalingshus-senior': 'Nordmaling',
	sotenasbostader: 'Sotenäs',
	stromstadsbyggen: 'Strömstad',
	'vannas-fastigheter': 'Vännäs'
};

/** "Malmö" -> "malmo", as Boio spells town slugs. */
function slug(text) {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** The catalog id for a name, as `landlordId()` in src/lib/landlords.ts makes it. */
function landlordId(name) {
	const id = name
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 60)
		.replace(/_+$/, '');
	return /^[a-z0-9][a-z0-9_]{1,59}$/.test(id) ? id : null;
}

// Town slug -> municipality: the biggest town of that name wins; a
// municipality's own name always maps to itself.
const townRows = [
	...readFileSync(townsMigration, 'utf8').matchAll(
		/^\t\((\d+), '((?:[^']|'')+)', '((?:[^']|'')+)', '(?:[^']|'')+', [\d.-]+, [\d.-]+, (\d+)\)/gm
	)
].map(([, , name, municipality, population]) => ({
	name: name.replaceAll("''", "'"),
	municipality: municipality.replaceAll("''", "'"),
	population: Number(population)
}));
if (townRows.length < 500)
	throw new Error(`Only ${townRows.length} towns read from ${townsMigration}`);
const byTown = new Map();
for (const t of [...townRows].sort((a, b) => a.population - b.population)) {
	byTown.set(slug(t.name), t.municipality);
}
for (const t of townRows) byTown.set(slug(t.municipality), t.municipality);
const knownMunicipalities = new Set(townRows.map((t) => t.municipality));
for (const [town, municipality] of Object.entries(TOWN_FIXES)) {
	if (!knownMunicipalities.has(municipality))
		throw new Error(`Unknown municipality ${municipality}`);
	if (!byTown.has(town)) byTown.set(town, municipality);
}
for (const municipality of Object.values(LANDLORD_FIXES)) {
	if (!knownMunicipalities.has(municipality))
		throw new Error(`Unknown municipality ${municipality}`);
}

const unmatched = new Map();
const seen = new Set();
const rows = [];
// Boio lists some landlords twice, once for their student or senior homes
// ("skovdebostader-student"); the plain page wins the shared id.
const special = (entry) => (/-(student|senior|trygghetsboende)$/.test(entry.slug) ? 1 : 0);
const entries = JSON.parse(readFileSync(dataFile, 'utf8')).sort((a, b) => special(a) - special(b));
for (const entry of entries) {
	const name = String(entry.name ?? '').trim();
	const boioSlug = String(entry.slug ?? '');
	const id = ALIASES[boioSlug] ?? landlordId(name);
	if (!name || name.length > 100 || !/^[a-z0-9-]{1,100}$/.test(boioSlug) || !id || seen.has(id)) {
		console.warn(`Skipped ${JSON.stringify(entry.slug)}: bad or duplicate name`);
		continue;
	}
	// Towns in Boio's order, which puts the most vacancies first.
	const municipalities = [];
	for (const town of entry.towns ?? []) {
		const municipality = byTown.get(town);
		if (!municipality) unmatched.set(town, (unmatched.get(town) ?? 0) + 1);
		else if (!municipalities.includes(municipality)) municipalities.push(municipality);
	}
	if (municipalities.length === 0 && LANDLORD_FIXES[boioSlug]) {
		municipalities.push(LANDLORD_FIXES[boioSlug]);
	}
	if (municipalities.length === 0) {
		console.warn(`Skipped ${boioSlug}: none of its towns is known (${entry.towns?.join(', ')})`);
		continue;
	}
	let website = typeof entry.site === 'string' ? entry.site.trim() : '';
	if (!/^https?:\/\/[^\s']+$/.test(website) || website.length > 300) website = null;
	seen.add(id);
	rows.push({ id, name, municipalities, website, boioSlug });
}

const quote = (text) => `'${text.replaceAll("'", "''")}'`;
const lines = rows
	.sort((a, b) => a.id.localeCompare(b.id))
	.map(
		(r) =>
			`\t(${quote(r.id)}, ${quote(r.name)}, ${quote(r.municipalities[0])}, ` +
			`array[${r.municipalities.map(quote).join(', ')}], ` +
			`${r.website ? quote(r.website) : 'null'}, ${quote(r.boioSlug)})`
	);

const sql = readFileSync(migration, 'utf8');
const begin = sql.indexOf('-- BEGIN LANDLORDS\n');
const end = sql.indexOf('-- END LANDLORDS');
if (begin < 0 || end < begin) throw new Error(`No BEGIN/END LANDLORDS lines in ${migration}`);
writeFileSync(
	migration,
	sql.slice(0, begin) +
		'-- BEGIN LANDLORDS\n' +
		'insert into landlord_seed (id, name, municipality, municipalities, website, boio_slug) values\n' +
		lines.join(',\n') +
		';\n' +
		sql.slice(end)
);
console.log(`${rows.length} landlords written to ${migration}`);
if (unmatched.size > 0) {
	console.log(
		`Boio towns without a known municipality (${unmatched.size}):`,
		[...unmatched.keys()].sort().join(', ')
	);
}
