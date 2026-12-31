import { describe, expect, it } from 'vitest';
import type { Furniture, Place, Room } from './furniture.ts';
import {
	apart,
	cornersOf,
	drawnPart,
	furnishingState,
	numberFurniture,
	partToPrint,
	placeLabels,
	placeName,
	PRINT_COOKIE,
	printCookie,
	printOutcome,
	type PlanToPrint,
	type Shape
} from './plan-print.ts';

const piece = (id: string, name = id): Furniture => ({ id, name, width_cm: 100, depth_cm: 50 });
const at = (x: number, y: number, turn = 0): Place => ({ x, y, turn });
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1,
	y1,
	x2,
	y2
});
const plan = (url: string, rooms: Room[], places: Record<string, Place>): PlanToPrint => ({
	url,
	scale: { ax: 0, ay: 0, bx: 1, by: 0, length_cm: 1000 },
	rooms,
	drawn: [],
	places: new Map(Object.entries(places))
});

describe('furnishingState', () => {
	const plans = [{ url: 'a' }, { url: 'b' }];
	it('asks for a scale and for furniture on the same drawing', () => {
		expect(furnishingState(plans, [], [{ plan_url: 'a' }])).toBe('none');
		expect(furnishingState(plans, [{ plan_url: 'a' }], [{ plan_url: 'b' }])).toBe('empty');
		expect(furnishingState(plans, [{ plan_url: 'b' }], [{ plan_url: 'b' }])).toBe('ready');
	});
	it('leaves out a drawing that the ad no longer has', () => {
		expect(furnishingState(plans, [{ plan_url: 'old' }], [{ plan_url: 'old' }])).toBe('none');
	});
});

describe('printOutcome', () => {
	const said = (value: string | null) => `theme=lamp; ${PRINT_COOKIE}=${value}; other=1`;
	it('reads only the answer to its own download', () => {
		expect(printOutcome(said(printCookie('a-1', 'done')), 'a-1')).toBe('done');
		expect(printOutcome(said(printCookie('a-1', 'failed')), 'a-1')).toBe('failed');
		expect(printOutcome(said(printCookie('a-1', 'done')), 'b-2')).toBeNull();
		expect(printOutcome('theme=lamp', 'a-1')).toBeNull();
	});
	it('puts nothing in the cookie but a plain name', () => {
		expect(printCookie(null, 'done')).toBeNull();
		expect(printCookie('a; path=/', 'done')).toBeNull();
	});
});

describe('apart', () => {
	it('numbers only the names that come more than once', () => {
		expect(apart(['Sovrum', 'Kök', 'sovrum'])).toEqual(['Sovrum 1', 'Kök', 'sovrum 2']);
	});
});

describe('numberFurniture', () => {
	const rooms = [room('Kök', 0, 0, 0.5, 1), room('Sovrum', 0.5, 0, 0.9, 1)];

	it('numbers room by room from the top, and names what stands nowhere', () => {
		const print = numberFurniture(
			[
				plan('a', rooms, {
					bed: at(0.7, 0.2),
					table: at(0.2, 0.8),
					chair: at(0.1, 0.1),
					bike: at(0.95, 0.5)
				})
			],
			['bed', 'table', 'chair', 'bike', 'lamp'].map((id) => piece(id))
		);
		const lists = print.rooms.map(({ name, pieces }) => [
			name,
			pieces.map(({ number, piece: { id } }) => `${number} ${id}`)
		]);
		expect(lists).toEqual([
			['Kök', ['1 chair', '2 table']],
			['Sovrum', ['3 bed']],
			[null, ['4 bike']]
		]);
		// The drawing has the same numbers as the lists.
		expect(print.plans[0].pieces.map(({ number, piece: { id } }) => `${number} ${id}`)).toEqual([
			'1 chair',
			'2 table',
			'3 bed',
			'4 bike'
		]);
		expect(print.unplaced.map(({ id }) => id)).toEqual(['lamp']);
	});

	it('goes on counting on the next floor, whose rooms can be told apart', () => {
		const print = numberFurniture(
			[plan('a', rooms, { bed: at(0.7, 0.2) }), plan('b', rooms, { table: at(0.6, 0.6) })],
			[piece('bed'), piece('table')]
		);
		expect(print.plans.map(({ pieces }) => pieces.map(({ number }) => number))).toEqual([[1], [2]]);
		expect(print.rooms.map(({ name }) => name)).toEqual(['Kök 1', 'Sovrum 1', 'Kök 2', 'Sovrum 2']);
		expect(print.unplaced).toEqual([]);
	});
});

describe('placeLabels', () => {
	const label = { width: 16, height: 13 };
	const area = { width: 540, height: 760 };
	const apartFrom = (a: { x: number; y: number }, b: { x: number; y: number }) =>
		Math.abs(a.x - b.x) >= label.width - 1e-6 || Math.abs(a.y - b.y) >= label.height - 1e-6;

	it('puts the number in the middle of a piece that has room for it', () => {
		const shape: Shape = { x: 100, y: 100, width: 80, height: 40, turn: 90 };
		expect(placeLabels([shape], [label], area)).toEqual([{ x: 100, y: 100, to: null }]);
	});

	it('keeps a rug’s number clear of the table on it', () => {
		const rug: Shape = { x: 200, y: 200, width: 120, height: 100, turn: 0 };
		const table: Shape = { x: 200, y: 200, width: 40, height: 40, turn: 0 };
		const [onRug, onTable] = placeLabels([rug, table], [label, label], area);
		expect(onTable).toEqual({ x: 200, y: 200, to: null });
		expect(onRug.to).toBeNull();
		expect(Math.max(Math.abs(onRug.x - 200) - 8, Math.abs(onRug.y - 200) - 6.5)).toBeGreaterThan(
			19.9
		);
	});

	it('puts the number of a small piece beside it, on the paper', () => {
		const [spot] = placeLabels([{ x: 3, y: 3, width: 8, height: 8, turn: 0 }], [label], area);
		expect(spot.to).toEqual({ x: 3, y: 3 });
		expect(spot.x).toBeGreaterThanOrEqual(8);
		expect(spot.y).toBeGreaterThanOrEqual(6.5);
	});

	it('draws the line to where the piece is seen', () => {
		const table: Shape = { x: 200, y: 200, width: 30, height: 14, turn: 0 };
		const lamp: Shape = { x: 200, y: 200, width: 18, height: 14, turn: 0 };
		const [onTable] = placeLabels([table, lamp], [label, label], area);
		expect(Math.abs(onTable.to!.x - 200)).toBeGreaterThan(9);
	});

	it('never puts one number on another, also with 60 pieces close together', () => {
		// Six tables with nine chairs each, in a corner of the page.
		const shapes: Shape[] = Array.from({ length: 6 }, (_, t) => {
			const [x, y] = [60 + (t % 3) * 70, 60 + Math.floor(t / 3) * 70];
			return [
				{ x, y, width: 34, height: 34, turn: 0 },
				...Array.from({ length: 9 }, (_, c) => ({
					x: x + Math.cos((c / 9) * 2 * Math.PI) * 22,
					y: y + Math.sin((c / 9) * 2 * Math.PI) * 22,
					width: 12,
					height: 12,
					turn: c * 40
				}))
			];
		}).flat();
		const spots = placeLabels(
			shapes,
			shapes.map(() => label),
			area
		);
		expect(spots).toHaveLength(60);
		for (const [i, a] of spots.entries())
			for (const b of spots.slice(i + 1)) expect(apartFrom(a, b)).toBe(true);
	});
});

describe('placeName', () => {
	const shape: Shape = { x: 30, y: 20, width: 60, height: 40, turn: 0 };
	const name = { width: 40, height: 12 };
	const kitchen = { x1: 0, y1: 0, x2: 200, y2: 100 };

	it('is in the room, clear of the furniture and the numbers', () => {
		const spot = placeName(kitchen, name, [shape], [{ x: 110, y: 10, width: 60, height: 20 }]);
		expect(spot.x - 20).toBeGreaterThanOrEqual(0);
		expect(spot.x + 20).toBeLessThanOrEqual(200);
		const clearOfShape = spot.x - 20 >= 60 || spot.y - 6 >= 40;
		const clearOfNumber = Math.abs(spot.x - 110) >= 50 || Math.abs(spot.y - 10) >= 16;
		expect(clearOfShape && clearOfNumber).toBe(true);
	});

	it('still gets a place in a room that is too small or full', () => {
		expect(placeName({ x1: 0, y1: 0, x2: 10, y2: 10 }, name, [], [])).toEqual({ x: 5, y: 5 });
		const full: Shape = { x: 100, y: 50, width: 200, height: 100, turn: 0 };
		expect(placeName(kitchen, name, [full], [])).toEqual({ x: 22, y: 8 });
	});
});

describe('cornersOf', () => {
	it('turns clockwise, with the back first', () => {
		const [a, b] = cornersOf({ x: 0, y: 0, width: 20, height: 10, turn: 90 });
		// Its back was up and is now to the right.
		expect([a.x, a.y, b.x, b.y].map(Math.round)).toEqual([5, -10, 5, 10]);
	});
});

describe('drawnPart', () => {
	const size = { width: 200, height: 100 };
	it('leaves out the empty paper, but keeps a little of it', () => {
		const grey = new Uint8Array(200 * 100).fill(255);
		grey[30 * 200 + 50] = 0;
		grey[60 * 200 + 120] = 100;
		expect(drawnPart(grey, size)).toEqual({ x1: 48, y1: 28, x2: 123, y2: 63 });
	});
	it('is all of an empty picture', () => {
		expect(drawnPart(new Uint8Array(200 * 100).fill(255), size)).toEqual({
			x1: 0,
			y1: 0,
			x2: 200,
			y2: 100
		});
	});
});

describe('partToPrint', () => {
	const size = { width: 400, height: 600 };
	const page = (boxes: [number, number, number, number][]) => {
		const grey = new Uint8Array(400 * 600).fill(255);
		for (const [x1, y1, x2, y2] of boxes)
			for (let y = y1; y < y2; y++) grey.fill(0, y * 400 + x1, y * 400 + x2);
		return grey;
	};
	const title: [number, number, number, number] = [20, 20, 380, 40];
	const footer: [number, number, number, number] = [20, 560, 380, 580];
	const walls: [number, number, number, number] = [100, 200, 220, 300];
	const balcony: [number, number, number, number] = [225, 220, 250, 260];
	const room = { x1: 110, y1: 210, x2: 200, y2: 290 };

	it('cuts a small home out of a page of texts, with its balcony', () => {
		expect(partToPrint(page([title, walls, balcony, footer]), size, [room])).toEqual({
			x1: 82,
			y1: 182,
			x2: 268,
			y2: 318
		});
	});

	it('keeps all of a drawing that the home takes up most of', () => {
		const shed: [number, number, number, number] = [100, 400, 160, 440];
		const part = partToPrint(page([walls, balcony, shed]), size, [room]);
		expect(part).toEqual({ x1: 94, y1: 194, x2: 256, y2: 446 });
	});

	it('never cuts off a piece that stands outside the drawing', () => {
		const part = partToPrint(page([walls]), size, [room, { x1: 20, y1: 250, x2: 60, y2: 280 }]);
		expect(part.x1).toBe(20);
	});

	it('prints all of it while no rooms or furniture are known', () => {
		expect(partToPrint(page([title, footer]), size, []).y2).toBe(586);
	});
});
