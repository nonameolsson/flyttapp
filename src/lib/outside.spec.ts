import { describe, expect, it } from 'vitest';
import {
	floorInText,
	isPlaceKnown,
	metresFrom,
	outsideQuery,
	parseFloor,
	readMap,
	viewFrom,
	type House,
	type Outside,
	type Spot
} from './outside.ts';
import type { GeomElement } from './surroundings.ts';

// Made up, in the sea.
const CELL = { cell_lat: 54500, cell_lng: 16500 };
const CENTER = { lat: 54.5, lng: 16.5 };
const PER_LNG = 111_195 * Math.cos((54.5 * Math.PI) / 180);
const placeAt = ([east, north]: Spot) => ({
	lat: CENTER.lat + north / 111_195,
	lng: CENTER.lng + east / PER_LNG
});
const line = (spots: Spot[]) => spots.map(placeAt).map(({ lat, lng }) => ({ lat, lon: lng }));
const square = (x: number, y: number, side = 10): Spot[] => [
	[x, y],
	[x + side, y],
	[x + side, y + side],
	[x, y + side]
];
const way = (tags: Record<string, string>, spots: Spot[]): GeomElement => ({
	type: 'way',
	id: 1,
	tags,
	geometry: line(spots)
});
const closed = (ring: Spot[]) => [...ring, ring[0]];
const empty: Outside = {
	houses: [],
	trees: [],
	rows: [],
	woods: [],
	greens: [],
	roads: [],
	water: []
};

describe('readMap', () => {
	const housesOf = (...elements: GeomElement[]) => readMap(elements, CENTER).houses;

	it('reads how high a house is from its height or its storeys', () => {
		const ring = closed(square(0, 0));
		const all: Record<string, string>[] = [
			{ building: 'yes', height: '12,5 m', 'building:levels': '9' },
			{ building: 'apartments', 'building:levels': '4' },
			{ building: 'yes' },
			{ building: 'yes', height: 'high' }
		];
		const heights = all.map((tags) => housesOf(way(tags, ring))[0].height);
		expect(heights).toEqual([12.5, 13, null, null]);
	});

	it('gives the outline in metres, without the first corner again', () => {
		expect(housesOf(way({ building: 'yes' }, closed(square(20, -30))))[0].ring).toEqual(
			square(20, -30)
		);
	});

	it('puts an outline together from its pieces and leaves its courtyard out', () => {
		const [a, b, c, d] = square(0, 0, 40);
		const [house, ...others] = housesOf({
			type: 'relation',
			id: 1,
			tags: { building: 'yes' },
			members: [
				{ type: 'way', role: 'outer', geometry: line([a, b, c]) },
				{ type: 'way', role: 'outer', geometry: line([a, d, c]) },
				{ type: 'way', role: 'inner', geometry: line(closed(square(10, 10))) }
			]
		});
		expect(others).toEqual([]);
		expect(house.ring).toHaveLength(4);
		expect(house.ring).toEqual(expect.arrayContaining([a, b, c, d]));
	});

	it('leaves out what is not seen', () => {
		const spots = closed(square(0, 0));
		const all = readMap(
			[
				way({ building: 'no' }, spots),
				way({ building: 'yes', location: 'underground' }, spots),
				way({ highway: 'primary', tunnel: 'yes' }, spots)
			],
			CENTER
		);
		expect(all).toEqual(empty);
	});

	it('sorts trees, woods, lawns and paths', () => {
		const spots = closed(square(0, 0));
		const all = readMap(
			[
				{ type: 'node', id: 2, ...line([[5, 6]])[0], tags: { natural: 'tree' } },
				way({ natural: 'tree_row' }, spots),
				way({ landuse: 'forest' }, spots),
				way({ leisure: 'park' }, spots),
				way({ highway: 'footway' }, spots),
				way({ highway: 'residential' }, spots)
			],
			CENTER
		);
		expect(all.trees).toEqual([[5, 6]]);
		expect([all.rows.length, all.woods.length, all.greens.length]).toEqual([1, 1, 1]);
		expect(all.roads.map(({ wide }) => wide)).toEqual([2.5, 7]);
	});
});

describe('viewFrom', () => {
	const house = (ring: Spot[], height: number | null = null): House => ({ ring, height });

	it('leaves out the house that the home is in, and measures from the home', () => {
		const outside = { ...empty, houses: [house(square(0, 0), 10), house(square(50, 0), 7)] };
		const view = viewFrom(outside, CELL, placeAt([5, 5]))!;
		expect(view.houses).toHaveLength(1);
		expect(view.houses[0]).toMatchObject({ height: 7, isGuess: false });
		expect(view.houses[0].ring[0][0]).toBeCloseTo(45, 0);
	});

	it('takes a house right beside an address as the home’s own, but never its shed', () => {
		const shed: House = { ring: square(-12, 0), height: null, small: true };
		const outside = { ...empty, houses: [shed, house(square(8, 0))] };
		const view = viewFrom(outside, CELL, placeAt([0, 5]))!;
		expect(view.houses).toMatchObject([{ height: 2.5, isGuess: true }]);
	});

	it('gives no view where the map has no house', () => {
		const outside = { ...empty, houses: [house(square(40, 0))] };
		expect(viewFrom(outside, CELL, CENTER)).toBeNull();
	});

	it('guesses a height from the houses around, when enough of them are known', () => {
		const own = house(square(-5, -5));
		const known = [7, 10, 13, 13, 16].map((height, i) => house(square(20 * (i + 1), 0), height));
		const guess = (houses: House[]) =>
			viewFrom({ ...empty, houses: [own, house(square(0, 50)), ...houses] }, CELL, CENTER)!
				.houses[0];
		expect(guess(known)).toMatchObject({ height: 13, isGuess: true });
		expect(guess(known.slice(0, 4))).toMatchObject({ height: 6, isGuess: true });
	});
});

it('counts metres east and north', () => {
	expect(metresFrom(CENTER)(placeAt([120, -80]))).toEqual([120, -80]);
});

it('asks for 300 m each way around the middle of the cell', () => {
	expect(outsideQuery(CENTER)).toContain('[bbox:54.49730,16.49535,54.50270,16.50465]');
});

it('knows the house from a street and its number only', () => {
	const at = (address: string | null, lat: number | null = 54.5) => isPlaceKnown({ address, lat });
	expect([at('Exempelgatan 3, Exempelstad'), at('Exempelgatan'), at(null)]).toEqual([
		true,
		false,
		false
	]);
	expect(at('Exempelgatan 3', null)).toBe(false);
});

it('takes only a whole number of stairs as the floor', () => {
	expect(['0', '12', '41', '-1', '1.5', ''].map(parseFloor)).toEqual([
		0,
		12,
		null,
		null,
		null,
		null
	]);
});

it.each([
	['En trea på tredje våningen med balkong.', 'tredje våningen'],
	['Lägenheten ligger på våning 2 av 4.', 'våning 2 av 4'],
	['Ljus tvåa, 3 tr, hiss finns.', '3 tr'],
	['Bostaden ligger två trappor upp.', 'två trappor upp'],
	['Ligger på bottenvåningen.', 'på bottenvåningen'],
	['It is on the 4th floor.', 'on the 4th floor'],
	['Golvet är av trä, 3 trevliga rum.', null],
	['Huset har garagevåning 2 minuter bort.', null],
	['Planlösningen är bra.', null]
])('reads the floor in "%s"', (text, floor) => expect(floorInText(text)).toBe(floor));
