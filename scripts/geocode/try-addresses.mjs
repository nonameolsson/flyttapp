// Tries home addresses against OpenRouteService's geocoder and prints what the
// app would do with each (spec 5, issue #260). Nothing is saved.
//
//   ORS_API_KEY=... node --experimental-strip-types scripts/geocode/try-addresses.mjs addresses.txt
//
// The file has one home per line: the address, a semicolon and the town, then
// optionally a semicolon and the municipality (else the town):
//
//   Exempelgatan 24 A, 58200 Linköping;Linköping
//   Exempelvägen 3;Ljungsbro;Linköping
//
// Each home costs one or two calls of the free plan's 1,000 a day.

import { readFile } from 'node:fs/promises';
import {
	addressParams,
	lookUpAddress,
	parseAddress,
	readCandidates,
	townOfArea
} from '../../src/lib/geocode.ts';

const key = process.env.ORS_API_KEY;
const file = process.argv[2];
if (!key || !file) {
	console.error('Set ORS_API_KEY and give a file of "address;town" lines.');
	process.exit(1);
}

const lines = (await readFile(file, 'utf8')).split('\n').filter((line) => line.trim());
let found = 0;
let calls = 0;

for (const line of lines) {
	const [address, area, municipality] = line.split(';').map((part) => part.trim());
	const parsed = parseAddress(address);
	if (!parsed) {
		console.log(`no number   ${address}`);
		continue;
	}
	const town = parsed.town ?? townOfArea(area ?? null);
	const home = { ...parsed, town, municipality: municipality || town };
	let status = 200;
	const result = await lookUpAddress(home, async (text) => {
		calls += 1;
		const response = await fetch(
			`https://api.heigit.org/pelias/v1/search?${addressParams(text, null)}`,
			{ headers: { authorization: key, accept: 'application/json' } }
		);
		status = response.status;
		return response.ok ? readCandidates(await response.json()) : null;
	});
	if (result.ok) {
		found += 1;
		const { lat, lng } = result.position;
		console.log(
			`found       ${address}  →  https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`
		);
	} else if (result.reason === 'unavailable') {
		console.log(`stopped: the service answered HTTP ${status}`);
		break;
	} else {
		console.log(`not found   ${address}`);
	}
}

console.log(`\n${found} of ${lines.length} found, ${calls} calls.`);
