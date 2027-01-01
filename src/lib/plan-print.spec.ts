import { describe, expect, it } from 'vitest';
import type { Furniture, Place, Room } from './furniture.ts';
import {
	apart,
	cornersOf,
	drawnPart,
	furnishingOf,
	numberFurniture,
	onPaper,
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
	drawing: 1,
	scale: { ax: 0, ay: 0, bx: 1, by: 0, length_cm: 1000 },
	measures: [],
	rooms,
	mirrored: false,
	drawn: [],
	places: new Map(Object.entries(places))
});

describe('furnishingOf', () => {
	const bare = { measured: true, hasRooms: false, placed: [] as string[] };
	it('asks for a scale and for furniture on the same drawing', () => {
		const state = (...plans: Parameters<typeof furnishingOf>[0]) =>
			furnishingOf(plans, ['bed']).state;
		expect(state({ ...bare, measured: false, placed: ['bed'] })).toBe('none');
		expect(state(bare, { ...bare, measured: false, placed: ['bed'] })).toBe('empty');
		expect(state(bare, { ...bare, placed: ['bed'] })).toBe('ready');
	});
	it('counts what stands on no drawing, and not what stays behind', () => {
		const plans = [
			{ ...bare, placed: ['bed', 'old'] },
			{ ...bare, hasRooms: true, placed: ['table'] },
			{ ...bare, measured: false, placed: ['lamp'] }
		];
		expect(furnishingOf(plans, ['bed', 'table', 'lamp', 'chair'])).toEqual({
			state: 'ready',
			signs: true,
			unplaced: 2
		});
		expect(furnishingOf([{ ...bare, placed: ['old'] }], ['bed']).state).toBe('empty');
	});
	it('makes no signs for the rooms of a drawing that is not printed', () => {
		const plans = [
			{ ...bare, placed: ['bed'] },
			{ ...bare, hasRooms: true }
		];
		expect(furnishingOf(plans, ['bed']).signs).toBe(false);
	});
});

describe('printOutcome', () => {
	const said = (value: string | null) => `theme=lamp; ${PRINT_COOKIE}=${value}; other=1`;
	it('reads only the answer to its own download', () => {
		expect(printOutcome(said(printCookie('a-1', 'done')), 'a-1')).toBe('done');
		expect(printOutcome(said(printCookie('a-1', 'failed')), 'a-1')).toBe('failed');
		expect(printOutcome(said(printCookie('a-1', 'signed_out')), 'a-1')).toBe('signed_out');
		expect(printOutcome(said(printCookie('a-1', 'done')), 'b-2')).toBeNull();
		expect(printOutcome(said('a-1.other'), 'a-1')).toBeNull();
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
		const lists = print.rooms.map(({ room, pieces }) => [
			room?.name ?? null,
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
		expect(print.rooms.map(({ room }) => room?.name)).toEqual([
			'Kök 1',
			'Sovrum 1',
			'Kök 2',
			'Sovrum 2'
		]);
		expect(print.rooms.map(({ plan }) => plan)).toEqual([0, 0, 1, 1]);
		expect(print.unplaced).toEqual([]);
	});
});

describe('placeLabels', () => {
	const label = { width: 16, height: 13 };
	const area = { x1: 0, y1: 0, x2: 540, y2: 760 };
	const only = { within: [label], beside: [label] };
	const apartFrom = (a: { x: number; y: number }, b: { x: number; y: number }) =>
		Math.abs(a.x - b.x) >= label.width - 1e-6 || Math.abs(a.y - b.y) >= label.height - 1e-6;

	it('puts the number in the middle of a piece that has room for it', () => {
		const shape: Shape = { x: 100, y: 100, width: 80, height: 40, turn: 90 };
		expect(placeLabels([shape], [only], area)).toEqual([{ x: 100, y: 100, to: null, look: label }]);
	});

	it('keeps a rug’s number clear of the table on it', () => {
		const rug: Shape = { x: 200, y: 200, width: 120, height: 100, turn: 0 };
		const table: Shape = { x: 200, y: 200, width: 40, height: 40, turn: 0 };
		const [onRug, onTable] = placeLabels([rug, table], [only, only], area);
		expect(onTable).toEqual({ x: 200, y: 200, to: null, look: label });
		expect(onRug.to).toBeNull();
		expect(Math.max(Math.abs(onRug.x - 200) - 8, Math.abs(onRug.y - 200) - 6.5)).toBeGreaterThan(
			19.9
		);
	});

	it('puts the number of a small piece beside it, on the paper', () => {
		const [spot] = placeLabels([{ x: 3, y: 3, width: 8, height: 8, turn: 0 }], [only], area);
		expect(spot.to).toEqual({ x: 3, y: 3 });
		expect(spot.x).toBeGreaterThanOrEqual(8);
		expect(spot.y).toBeGreaterThanOrEqual(6.5);
	});

	it('draws the line to where the piece is seen', () => {
		const table: Shape = { x: 200, y: 200, width: 30, height: 14, turn: 0 };
		const lamp: Shape = { x: 200, y: 200, width: 18, height: 14, turn: 0 };
		const [onTable] = placeLabels([table, lamp], [only, only], area);
		expect(Math.abs(onTable.to!.x - 200)).toBeGreaterThan(9);
	});

	it('takes the best look that fits, and the smallest for all where it is crowded', () => {
		const large = { width: 60, height: 30 };
		const looks = { within: [large, label], beside: [label] };
		const wide: Shape = { x: 100, y: 100, width: 80, height: 40, turn: 0 };
		const narrow: Shape = { x: 300, y: 100, width: 20, height: 90, turn: 0 };
		const found = placeLabels([wide, narrow], [looks, looks], area);
		expect(found.map(({ look }) => look)).toEqual([large, label]);
		const tight = { x1: 0, y1: 0, x2: 72, y2: 30 };
		const small: Shape = { x: 36, y: 15, width: 70, height: 30, turn: 0 };
		const both = placeLabels([small, small], [looks, looks], tight);
		expect(both.map(({ look }) => look)).toEqual([label, label]);
		expect(apartFrom(both[0], both[1])).toBe(true);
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
			shapes.map(() => only),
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

describe('onPaper', () => {
	const size = { width: 2, height: 1 };
	it('leaves a picture that holds everything as it is', () => {
		const grey = Uint8Array.of(1, 2);
		const all = onPaper(grey, size, [{ x1: 0, y1: 0, x2: 2, y2: 1 }]);
		expect(all).toEqual({ grey, size, left: 0, top: 0 });
	});
	it('adds white paper for a balcony outside it', () => {
		const wider = onPaper(Uint8Array.of(1, 2), size, [{ x1: -0.5, y1: 0, x2: 1, y2: 1.5 }]);
		expect(wider.size).toEqual({ width: 3, height: 2 });
		expect([wider.left, wider.top]).toEqual([1, 0]);
		expect([...wider.grey]).toEqual([255, 1, 2, 255, 255, 255]);
	});
});
