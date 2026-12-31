import { describe, expect, it } from 'vitest';
import {
	areaProfile,
	cellCenter,
	chooseFeatures,
	highlights,
	loud,
	metresTo,
	roundDistance,
	surroundingsQuery,
	type GeomElement
} from './surroundings.ts';

// Everything here is made up, around a point in the sea.
const CENTER = { lat: 54.5, lng: 16.5 };
const PER_LAT = 111_195;
const PER_LNG = PER_LAT * Math.cos((CENTER.lat * Math.PI) / 180);

/** A position some metres north and east of the center. */
const at = (north: number, east: number) => ({
	lat: CENTER.lat + north / PER_LAT,
	lon: CENTER.lng + east / PER_LNG
});

let id = 0;
const node = (tags: Record<string, string>, north: number, east = 0): GeomElement => ({
	type: 'node',
	id: ++id,
	tags,
	...at(north, east)
});
const way = (tags: Record<string, string>, ...points: [number, number][]): GeomElement => ({
	type: 'way',
	id: ++id,
	tags,
	geometry: points.map(([north, east]) => at(north, east))
});

const profileOf = (elements: GeomElement[], home = CENTER) =>
	areaProfile(chooseFeatures(elements, CENTER), home);
const line = (elements: GeomElement[], kind: string) =>
	profileOf(elements).closeBy.find((l) => (l.kinds as string[]).includes(kind))!.nearest;

describe('surroundingsQuery', () => {
	it('asks around the middle of the cell, a little wider than what is shown', () => {
		const query = surroundingsQuery(cellCenter({ cell_lat: 54500, cell_lng: 16500 }));
		expect(query).toContain('nwr["shop"="supermarket"](54.48143,16.46802,54.51857,16.53198);');
		expect(query).toContain('"railway"~"^(rail|light_rail|narrow_gauge|subway|tram)$"](54.49762,');
		expect(query).toContain('out geom;');
	});
});

describe('metresTo', () => {
	it('measures to the nearest part of a line, not to its corners', () => {
		const road = chooseFeatures([way({ highway: 'primary' }, [40, -900], [40, 900])], CENTER);
		expect(metresTo(CENTER, road[0].lines)).toBeCloseTo(40, 0);
	});
});

describe('areaProfile', () => {
	it('gives the nearest of each kind, named or not', () => {
		const elements = [
			node({ amenity: 'kindergarten', name: 'Långt bort' }, 900),
			node({ amenity: 'kindergarten' }, 300),
			node({ shop: 'supermarket', name: 'Påhittat Livs' }, 450)
		];
		expect(line(elements, 'preschool')).toMatchObject({ kind: 'preschool', name: null });
		expect(line(elements, 'preschool')!.metres).toBeCloseTo(300, 0);
		expect(line(elements, 'grocery')!.name).toBe('Påhittat Livs');
		expect(line(elements, 'pharmacy')).toBeNull();
	});

	it('shows a park or a beach on one line, whichever is nearer', () => {
		const park = way({ leisure: 'park' }, [500, 0], [600, 0], [600, 100], [500, 0]);
		const beach = node({ natural: 'beach', name: 'Stranden' }, 200);
		expect(line([park], 'park')!.kind).toBe('park');
		expect(line([park, beach], 'park')).toMatchObject({ kind: 'beach', name: 'Stranden' });
		expect(
			line([way({ leisure: 'park', access: 'private' }, [50, 0], [60, 0])], 'park')
		).toBeNull();
	});

	it('reads the outline of a relation and skips its holes and gaps', () => {
		const relation: GeomElement = {
			type: 'relation',
			id: 1,
			tags: { leisure: 'park' },
			members: [
				{ type: 'way', role: 'inner', geometry: [at(100, 0), at(110, 0)] },
				{ type: 'way', role: 'outer', geometry: [at(700, 0), null, at(400, 0), at(400, 50)] }
			]
		};
		expect(line([relation], 'park')!.metres).toBeCloseTo(400, 0);
	});

	it('measures from the home itself, and keeps what is nearest from any corner of the cell', () => {
		// From the middle the southern stop is nearer; from a home to the north the other is.
		const elements = [
			node({ highway: 'bus_stop', name: 'Södra' }, -100),
			node({ highway: 'bus_stop', name: 'Norra' }, 150)
		];
		const north = at(50, 0);
		const { closeBy } = profileOf(elements, { lat: north.lat, lng: north.lon });
		const bus = closeBy.find((l) => l.kinds[0] === 'bus')!.nearest!;
		expect(bus.name).toBe('Norra');
		expect(bus.metres).toBeCloseTo(100, 0);
	});

	it('names what may be heard only when it is near enough', () => {
		const elements = [
			way({ highway: 'secondary', ref: '999' }, [40, -50], [40, 50]),
			way({ railway: 'rail' }, [230, -50], [230, 50]),
			node({ amenity: 'pub' }, 130)
		];
		expect(profileOf(elements).noise).toEqual([
			{ kind: 'road', name: null, ref: '999', metres: expect.closeTo(40, 0) as number }
		]);
	});

	it('leaves out roads and tracks in tunnels', () => {
		const tunnel = way({ railway: 'rail', tunnel: 'yes' }, [20, -50], [20, 50]);
		expect(profileOf([tunnel]).noise).toEqual([]);
	});
});

describe('highlights', () => {
	it('opens with what may be heard, then the shop and the bus', () => {
		const elements = [
			node({ amenity: 'school' }, 100),
			node({ highway: 'bus_stop', ref: 'A' }, 120),
			node({ shop: 'supermarket' }, 340),
			node({ amenity: 'pub' }, 50),
			way({ highway: 'primary' }, [40, -50], [40, 50])
		];
		const places = highlights(profileOf(elements));
		expect(places.map(({ kind }) => kind)).toEqual(['road', 'grocery', 'bus']);
		// Only a road goes by its number.
		expect(places[2]).toEqual({ kind: 'bus', name: null, metres: expect.any(Number) as number });
	});
});

describe('loud', () => {
	it('names a railway as far as it is looked for, and a road only when it is close', () => {
		const rail = way({ railway: 'rail' }, [170, -50], [170, 50]);
		const near = way({ highway: 'primary' }, [40, -50], [40, 50]);
		const far = way({ highway: 'primary' }, [120, -50], [120, 50]);
		const kinds = (elements: GeomElement[]) => loud(profileOf(elements)).map(({ kind }) => kind);
		expect(kinds([rail, near])).toEqual(['road', 'railway']);
		expect(kinds([far, node({ amenity: 'pub' }, 20)])).toEqual([]);
	});
});

describe('chooseFeatures', () => {
	it('saves only what can be nearest, and only the near part of a long shape', () => {
		const features = chooseFeatures(
			[
				node({ amenity: 'school' }, 200),
				node({ amenity: 'school' }, 1500),
				way({ highway: 'primary' }, [50, -100], [50, 100], [50, 2000], [50, 4000])
			],
			CENTER
		);
		expect(features.filter((f) => f.kind === 'school')).toHaveLength(1);
		expect(features.find((f) => f.kind === 'road')!.lines[0]).toHaveLength(3);
	});
});

describe('roundDistance', () => {
	it.each([
		[3, { unit: 'm', value: 10 }],
		[84, { unit: 'm', value: 80 }],
		[994, { unit: 'm', value: 990 }],
		[996, { unit: 'km', value: 1 }],
		[1240, { unit: 'km', value: 1.2 }]
	])('%d m', (metres, expected) => {
		expect(roundDistance(metres)).toEqual(expected);
	});
});
