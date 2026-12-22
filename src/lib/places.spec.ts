import { describe, expect, it } from 'vitest';
import {
	commuteStops,
	chooseDefaultPlaces,
	matrixChunks,
	overpassQuery,
	parseCommuteForm,
	parsePlaceForm,
	sortPlaces,
	splitMinutes,
	toMinutes,
	transitPending,
	travelPending,
	travelRows,
	type OverpassElement
} from './places.ts';

const center = { lat: 55.5, lng: 14.3 };

function form(fields: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.append(key, value);
	return data;
}

/** A made-up OpenStreetMap node about `km` north of the center. */
function node(id: number, km: number, tags: Record<string, string>): OverpassElement {
	return { type: 'node', id, lat: center.lat + km / 111.2, lon: center.lng, tags };
}

describe('overpassQuery', () => {
	it('asks for the kinds of default places around the center', () => {
		const query = overpassQuery(center, 4000);
		expect(query).toContain('[out:json]');
		expect(query).toContain('nwr["shop"="supermarket"](around:4000,55.50000,14.30000);');
		expect(query).toContain('"amenity"="bus_station"');
		expect(query).toContain('out center tags;');
	});
});

describe('chooseDefaultPlaces', () => {
	it('keeps the town centre, the nearest stores, care and the bus station', () => {
		const places = chooseDefaultPlaces(
			[
				node(1, 3, { shop: 'supermarket', name: 'Långt bort' }),
				node(2, 0.5, { shop: 'supermarket', name: 'Exempelbutiken' }),
				node(3, 1, { shop: 'supermarket', brand: 'Påhittat' }),
				node(4, 2, { shop: 'supermarket', name: 'Tredje' }),
				node(5, 0.2, { shop: 'supermarket' }),
				node(6, 1, { amenity: 'clinic', name: 'Vårdcentralen' }),
				node(7, 0.5, { amenity: 'doctors', name: 'Läkarhuset' }),
				node(8, 4, { amenity: 'hospital', name: 'Lasarettet' }),
				node(9, 0.3, { public_transport: 'station', bus: 'yes', name: 'Hållplats' }),
				{
					type: 'way',
					id: 10,
					center: { lat: center.lat + 0.4 / 111.2, lon: center.lng },
					tags: { amenity: 'bus_station', name: 'Busstationen' }
				}
			],
			center,
			'Exempelby'
		);
		expect(places.map((p) => [p.osmId, p.category, p.name])).toEqual([
			['center', 'centre', 'Exempelby'],
			['node/2', 'grocery', 'Exempelbutiken'],
			['node/3', 'grocery', 'Påhittat'],
			['node/4', 'grocery', 'Tredje'],
			['node/7', 'health', 'Läkarhuset'],
			['node/8', 'health', 'Lasarettet'],
			['way/10', 'bus', 'Busstationen']
		]);
		expect(places[0]).toMatchObject(center);
	});

	it('falls back to a bus station tagged as public transport', () => {
		const places = chooseDefaultPlaces(
			[node(9, 0.3, { public_transport: 'station', bus: 'yes', name: 'Hållplats' })],
			center,
			'Exempelby'
		);
		expect(places.map((p) => p.osmId)).toEqual(['center', 'node/9']);
	});

	it('gives just the centre when nothing was found', () => {
		expect(chooseDefaultPlaces([], center, 'Exempelby')).toHaveLength(1);
	});
});

describe('matrixChunks', () => {
	it('keeps sources × destinations within the limit', () => {
		const sources = Array.from({ length: 500 }, (_, i) => i);
		const chunks = matrixChunks(sources, 10);
		expect(chunks.map((c) => c.length)).toEqual([200, 200, 100]);
		expect(matrixChunks(sources, 100).every((c) => c.length * 100 <= 3500)).toBe(true);
		expect(matrixChunks(sources, 0)).toEqual([]);
		expect(matrixChunks([1], 5000)).toEqual([[1]]);
	});
});

describe('minutes', () => {
	it('turns seconds into minutes with one decimal', () => {
		expect(toMinutes(754)).toBe(12.6);
		expect(toMinutes(null)).toBeNull();
		expect(toMinutes(undefined)).toBeNull();
	});

	it('splits into hours and minutes, at least one minute', () => {
		expect(splitMinutes(12.6)).toEqual({ hours: 0, minutes: 13 });
		expect(splitMinutes(65)).toEqual({ hours: 1, minutes: 5 });
		expect(splitMinutes(0.2)).toEqual({ hours: 0, minutes: 1 });
	});
});

describe('travel rows', () => {
	const places = [
		{
			id: 'g',
			name: 'Butik',
			category: 'grocery',
			lat: 0,
			lng: 0,
			is_default: true,
			search_area_id: 'a',
			arrive_by: '08:30:00'
		},
		{
			id: 'w',
			name: 'Jobbet',
			category: 'work',
			lat: 0,
			lng: 0,
			is_default: false,
			search_area_id: null,
			arrive_by: '08:30:00'
		},
		{
			id: 'c',
			name: 'Exempelby',
			category: 'centre',
			lat: 0,
			lng: 0,
			is_default: true,
			search_area_id: 'a',
			arrive_by: '08:30:00'
		}
	] as const;

	it('puts own places first, then defaults by kind', () => {
		expect(sortPlaces(places).map((p) => p.id)).toEqual(['w', 'c', 'g']);
	});

	it('collects the times per place and knows what is missing', () => {
		const rows = travelRows(places, [
			{ place_id: 'w', mode: 'walking', minutes: 30 },
			{ place_id: 'w', mode: 'cycling', minutes: 10 },
			{ place_id: 'w', mode: 'driving', minutes: null }
		]);
		expect(rows[0].minutes).toEqual({ walking: 30, cycling: 10, driving: null });
		expect(rows[1].minutes).toEqual({});
		expect(travelPending(rows)).toBe(true);
		expect(travelPending(rows.slice(0, 1))).toBe(false);
	});

	it('keeps bus and train times apart: own places only, and never pending for the matrix', () => {
		const matrix = (['walking', 'cycling', 'driving'] as const).map((mode) => ({
			place_id: 'w',
			mode,
			minutes: 9
		}));
		const without = travelRows(places, matrix);
		expect(travelPending(without.slice(0, 1))).toBe(false);
		expect(transitPending(without)).toBe(true);
		const none = { place_id: 'w', mode: 'transit' as const, minutes: null };
		const withAnswer = travelRows(places, [...matrix, { ...none, changes: null, departures: 0 }]);
		// "No trip" is an answer, and default places are never asked about.
		expect(transitPending(withAnswer)).toBe(false);
		expect(withAnswer[0].transit).toEqual({ changes: null, departures: 0 });
	});
});

describe('parsePlaceForm', () => {
	it('reads an address', () => {
		expect(
			parsePlaceForm(form({ name: 'Jobbet', category: 'work', location: 'Storgatan 1, Exempelby' }))
		).toEqual({
			ok: true,
			value: {
				name: 'Jobbet',
				category: 'work',
				location: 'Storgatan 1, Exempelby',
				coordinates: null,
				arriveBy: '08:30'
			}
		});
	});

	it('reads coordinates, so no lookup is needed', () => {
		const parsed = parsePlaceForm(
			form({ name: 'Skolan', category: 'school', location: '55.5565, 14.3532' })
		);
		expect(parsed.ok && parsed.value.coordinates).toEqual({ lat: 55.5565, lng: 14.3532 });
	});

	it('reads when to arrive', () => {
		const place = { name: 'Skolan', category: 'school', location: 'Skolgatan 1' };
		const parsed = parsePlaceForm(form({ ...place, arrive_by: '07:45' }));
		expect(parsed.ok && parsed.value.arriveBy).toBe('07:45');
		expect(parsePlaceForm(form({ ...place, arrive_by: '25:00' }))).toEqual({
			ok: false,
			errors: { arrive_by: true }
		});
	});

	it('refuses a missing name, a default category or no location', () => {
		expect(parsePlaceForm(form({ name: '', category: 'grocery', location: '' }))).toEqual({
			ok: false,
			errors: { name: true, category: true, location: true }
		});
	});
});

describe('commuteStops', () => {
	const place = (id: string, is_default: boolean) => ({
		...center,
		id,
		name: id,
		category: is_default ? ('grocery' as const) : ('work' as const),
		is_default,
		search_area_id: null,
		arrive_by: '08:30'
	});
	const rows = travelRows(
		[place('jobb', false), place('skola', false), place('butik', true)],
		[
			{ place_id: 'jobb', mode: 'transit', minutes: 40 },
			{ place_id: 'butik', mode: 'walking', minutes: 5 }
		]
	);

	it('counts every own place when none is chosen, with those not known yet', () => {
		expect(commuteStops(rows, { commute_mode: 'transit', commute_place_ids: [] })).toEqual([
			{ name: 'jobb', minutes: 40 },
			{ name: 'skola', minutes: undefined }
		]);
	});

	it('counts the chosen places, but never a default place by bus and train', () => {
		const commute_place_ids = ['jobb', 'butik'];
		expect(
			commuteStops(rows, { commute_mode: 'walking', commute_place_ids }).map((s) => s.name)
		).toEqual(['jobb', 'butik']);
		expect(
			commuteStops(rows, { commute_mode: 'transit', commute_place_ids }).map((s) => s.name)
		).toEqual(['jobb']);
	});
});

describe('parseCommuteForm', () => {
	const a = '11111111-1111-4111-8111-111111111111';
	const b = '22222222-2222-4222-8222-222222222222';

	it('reads the mode, minutes and known places', () => {
		const data = form({ commute_mode: 'walking', commute_target_min: '10', commute_max_min: '30' });
		data.append('commute_place', a);
		data.append('commute_place', a);
		data.append('commute_place', b);
		data.append('commute_place', 'not-an-id');
		expect(parseCommuteForm(data, [{ id: a, is_default: true }])).toEqual({
			ok: true,
			value: {
				commute_mode: 'walking',
				commute_target_min: 10,
				commute_max_min: 30,
				commute_place_ids: [a]
			}
		});
	});

	const base = { commute_mode: 'walking', commute_target_min: '10', commute_max_min: '30' };
	const visible = [
		{ id: a, is_default: false },
		{ id: b, is_default: true }
	];

	it('counts own places only by bus and train', () => {
		const data = form({ ...base, commute_mode: 'transit', commute_which: 'some' });
		data.append('commute_place', b);
		expect(parseCommuteForm(data, visible)).toEqual({
			ok: false,
			errors: { commute_place: 'none' }
		});
		data.append('commute_place', a);
		expect(parseCommuteForm(data, visible)).toMatchObject({ value: { commute_place_ids: [a] } });
	});

	it('keeps no choice when every own place counts, and reads the weight', () => {
		const data = form({ ...base, commute_which: 'all', weight_commute: '7' });
		data.append('commute_place', a);
		expect(parseCommuteForm(data, visible)).toMatchObject({
			value: { commute_place_ids: [], weight_commute: 7 }
		});
		expect(parseCommuteForm(form({ ...base, weight_commute: '11' }), visible)).not.toHaveProperty(
			'value.weight_commute'
		);
	});

	it('refuses an unknown mode and a maximum at or below the target', () => {
		expect(
			parseCommuteForm(
				form({ commute_mode: 'flying', commute_target_min: '20', commute_max_min: '20' }),
				[]
			)
		).toEqual({ ok: false, errors: { commute_mode: 'invalid', commute_max_min: 'below_target' } });
		expect(
			parseCommuteForm(
				form({ commute_mode: 'driving', commute_target_min: '0', commute_max_min: '999' }),
				[]
			)
		).toEqual({ ok: false, errors: { commute_target_min: 'invalid', commute_max_min: 'invalid' } });
	});
});
