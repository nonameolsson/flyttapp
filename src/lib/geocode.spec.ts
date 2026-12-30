import { describe, expect, it, vi } from 'vitest';
import {
	judge,
	lookUpAddress,
	parseAddress,
	readCandidates,
	townOfArea,
	type AddressCandidate,
	type HomeToFind,
	type Search
} from './geocode.ts';

// Made-up streets and positions.

describe('parseAddress', () => {
	const parts = (address: string) => {
		const read = parseAddress(address);
		return read && [read.street, read.number, read.letter, read.postalCode, read.town];
	};

	it('takes the real forms apart', () => {
		expect(parts('Provgatan 24 A, 58432 Linköping')).toEqual([
			'Provgatan',
			'24',
			'a',
			'58432',
			'Linköping'
		]);
		expect(parts('Provgatan 42- A')).toEqual(['Provgatan', '42', 'a', null, null]);
		expect(parts('Prov Allé 1.111')).toEqual(['Prov Allé', '1', null, null, null]);
		expect(parts('Provgatan 4C')).toEqual(['Provgatan', '4', 'c', null, null]);
		expect(parts('Norra Provvägen 120 C')).toEqual(['Norra Provvägen', '120', 'c', null, null]);
		expect(parts('Provgatan 3 lgh 1102')).toEqual(['Provgatan', '3', null, null, null]);
		expect(parts('Provgatan 12-14, 582 00 Linköping')).toEqual([
			'Provgatan',
			'12',
			null,
			'58200',
			'Linköping'
		]);
		expect(parts('Provgården 8 (2 tr)')).toEqual(['Provgården', '8', null, null, null]);
	});

	it('gives nothing without a street and a number', () => {
		expect(parseAddress('Provgatan')).toBeNull();
		expect(parseAddress('582 32 Linköping')).toBeNull();
		expect(parseAddress('')).toBeNull();
	});

	it('reads the town of an area name', () => {
		expect(townOfArea('Simrishamn, Skåne')).toBe('Simrishamn');
		expect(townOfArea(null)).toBeNull();
	});
});

const home: HomeToFind = {
	street: 'Provgatan',
	number: '24',
	letter: 'a',
	postalCode: null,
	town: 'Linköping',
	municipality: 'Linköping'
};

const at = (over: Partial<AddressCandidate> = {}): AddressCandidate => ({
	lat: 58.4,
	lng: 15.6,
	layer: 'address',
	matchType: 'exact',
	street: 'Provgatan',
	houseNumber: '24A',
	postalCode: null,
	neighbourhood: null,
	borough: null,
	locality: 'Linköping',
	localadmin: null,
	county: 'Linköping',
	...over
});

describe('judge', () => {
	const found = { ok: true, position: { lat: 58.4, lng: 15.6 } };

	it('accepts the right street and number in the right town', () => {
		expect(judge(home, '24a', [at()])).toEqual(found);
		expect(judge(home, '24a', [at({ houseNumber: '24 A', street: 'PROVGATAN' })])).toEqual(found);
	});

	it.each([
		['only the street', at({ layer: 'street', houseNumber: null })],
		['a town centre', at({ layer: 'locality', street: null, houseNumber: null })],
		['another number', at({ houseNumber: '26' })],
		['another letter', at({ houseNumber: '24B' })],
		['another street', at({ street: 'Provvägen' })],
		['an estimated number', at({ matchType: 'interpolated' })],
		['another town', at({ locality: 'Norrköping', county: 'Norrköping' })]
	])('refuses %s', (_, candidate) => {
		expect(judge(home, '24a', [candidate])).toEqual({ ok: false, why: 'none' });
	});

	it.each([
		['20', '18-20'],
		['20', '18 – 22'],
		['18', '18;20'],
		['104', '104B']
	])('takes the building that has number %s: %s', (asked, houseNumber) => {
		const plain = { ...home, number: asked, letter: null };
		expect(judge(plain, asked, [at({ houseNumber })])).toEqual(found);
	});

	it.each([
		['19', '18-20'],
		['24', '18-20'],
		['1820', '18-20'],
		['10', '104B']
	])('does not take number %s for %s', (asked, houseNumber) => {
		const plain = { ...home, number: asked, letter: null };
		expect(judge(plain, asked, [at({ houseNumber })])).toEqual({ ok: false, why: 'none' });
	});

	it('takes the number itself before a building that has it too', () => {
		const range = at({ houseNumber: '18-20', lat: 58.42 });
		const plain = { ...home, number: '20', letter: null };
		expect(judge(plain, '20', [range, at({ houseNumber: '20' })])).toEqual(found);
	});

	it('does not take a neighbouring entrance for the one asked for', () => {
		expect(judge(home, '24', [at({ houseNumber: '24B' })])).toEqual({ ok: false, why: 'none' });
	});

	it('takes the municipality for a home named by it', () => {
		const village = at({ locality: 'Ljungsbro', county: 'Linköpings kommun' });
		expect(judge(home, '24a', [village])).toEqual(found);
	});

	it('does not take another town for a village home, unless the postal code agrees', () => {
		const ljungsbro = { ...home, town: 'Ljungsbro' };
		expect(judge(ljungsbro, '24a', [at()])).toEqual({ ok: false, why: 'none' });
		expect(judge(ljungsbro, '24a', [at({ locality: 'Ljungsbro' })])).toEqual(found);
		expect(judge(ljungsbro, '24a', [at({ locality: null })])).toEqual(found);
		expect(
			judge({ ...ljungsbro, postalCode: '58571' }, '24a', [at({ postalCode: '585 71' })])
		).toEqual(found);
	});

	it('prefers the match in the town itself over one elsewhere in the municipality', () => {
		const village = at({ locality: 'Ljungsbro', lat: 58.5 });
		expect(judge(home, '24a', [village, at()])).toEqual(found);
	});

	it('refuses two places far apart, and takes two close together', () => {
		expect(judge(home, '24a', [at(), at({ lat: 58.42 })])).toEqual({
			ok: false,
			why: 'ambiguous'
		});
		expect(judge(home, '24a', [at(), at({ lat: 58.4001 })])).toEqual(found);
	});
});

describe('lookUpAddress', () => {
	it('asks with the letter and takes the bare number from the same answer', async () => {
		const search = vi.fn<Search>(() => Promise.resolve([at({ houseNumber: '24' })]));
		expect(await lookUpAddress(home, search)).toMatchObject({ ok: true });
		expect(search.mock.calls).toEqual([['Provgatan 24a, Linköping']]);
	});

	it('tries the number without the letter when nothing fits', async () => {
		const search = vi.fn<Search>((text) =>
			Promise.resolve(text.includes('24a') ? [] : [at({ houseNumber: '24' })])
		);
		expect(await lookUpAddress(home, search)).toMatchObject({ ok: true });
		expect(search).toHaveBeenLastCalledWith('Provgatan 24, Linköping');
	});

	it('tells not found from unavailable', async () => {
		expect(await lookUpAddress(home, () => Promise.resolve([]))).toEqual({
			ok: false,
			reason: 'not_found'
		});
		expect(await lookUpAddress(home, () => Promise.resolve(null))).toEqual({
			ok: false,
			reason: 'unavailable'
		});
	});
});

describe('readCandidates', () => {
	it('reads a Pelias answer and skips a feature without coordinates', () => {
		const body = {
			features: [
				{
					geometry: { coordinates: [15.6, 58.4] },
					properties: {
						layer: 'address',
						match_type: 'exact',
						street: 'Provgatan',
						housenumber: '24A',
						postalcode: '58432',
						locality: 'Linköping',
						county: 'Linköping'
					}
				},
				{ properties: { layer: 'address' } }
			]
		};
		expect(readCandidates(body)).toEqual([at({ postalCode: '58432' })]);
		expect(readCandidates(null)).toEqual([]);
	});
});
