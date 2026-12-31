import { describe, expect, it } from 'vitest';
import {
	estimateFor,
	withoutRoom,
	type Piece,
	type PlanFacts,
	type Space
} from './furniture-estimate.ts';
import type { PlanReading } from './plan-reading.ts';

let ids = 0;
const piece = (name: string, width_cm: number, depth_cm: number): Piece => ({
	id: String(ids++),
	name,
	width_cm,
	depth_cm
});
const space = (name: string, width: number, depth: number): Space => ({
	name,
	width,
	depth,
	taken: []
});
const names = (pieces: Piece[], spaces: Space[]) =>
	withoutRoom(pieces, spaces).map(({ name }) => name);

describe('withoutRoom', () => {
	it('places everything where there is floor, and names what has none', () => {
		const home = [space('Sovrum', 300, 300), space('Vardagsrum', 400, 350)];
		const pieces = [piece('Dubbelsäng', 180, 200), piece('Soffa', 220, 95)];
		expect(names(pieces, home)).toEqual([]);
		expect(names([...pieces, piece('Soffa 5 m', 500, 95)], home)).toEqual(['Soffa 5 m']);
	});

	it('turns a piece a quarter turn when only that way has room', () => {
		expect(names([piece('Hylla', 200, 40)], [space('Hall', 50, 210)])).toEqual([]);
	});

	it('fills a room to the wall, but no further', () => {
		const room = [space('Rum', 200, 200)];
		const box = () => piece('Låda', 100, 100);
		expect(names([box(), box(), box(), box()], room)).toEqual([]);
		expect(names([box(), box(), box(), box(), box()], room)).toEqual(['Låda']);
	});

	it('keeps a bed to the bedroom and a sofa to the living room', () => {
		const home = [space('Sovrum', 150, 210), space('Vardagsrum', 500, 500)];
		expect(names([piece('Säng', 140, 200)], home)).toEqual([]);
		expect(names([piece('Dubbelsäng', 180, 200)], home)).toEqual(['Dubbelsäng']);
		expect(names([piece('Soffa', 140, 90), piece('Säng', 140, 200)], home)).toEqual([]);
		expect(
			names([piece('Soffa', 220, 95)], [space('Sovrum', 500, 500), space('Vardagsrum', 90, 90)])
		).toEqual(['Soffa']);
	});

	it('puts the bed in the living room of a home without a bedroom, or in a room without a use', () => {
		const bed = piece('Säng', 140, 200);
		expect(names([bed], [space('Allrum', 400, 400), space('Kök', 300, 300)])).toEqual([]);
		expect(names([bed], [space('Rum', 400, 400), space('Sovrum', 90, 90)])).toEqual([]);
	});

	it('never uses a bathroom or a balcony', () => {
		const home = [space('Badrum', 500, 500), space('WC', 500, 500), space('Balkong', 500, 500)];
		expect(names([piece('Kista', 50, 50)], home)).toEqual(['Kista']);
		expect(names([piece('Kista', 50, 50)], [])).toEqual(['Kista']);
	});

	it('lets a rug lie under the other furniture', () => {
		const home = [space('Vardagsrum', 220, 200)];
		expect(names([piece('Matta', 200, 200), piece('Soffa', 220, 95)], home)).toEqual([]);
	});
});

const rooms = [
	{ name: 'Sovrum', x1: 0, y1: 0, x2: 0.5, y2: 1 },
	{ name: 'Vardagsrum', x1: 0.5, y1: 0, x2: 1, y2: 1 }
];
/** The whole drawing's width is 8 m. */
const scale = { ax: 0, ay: 0, bx: 0.5, by: 0, length_cm: 400 };
const reading = (over: Partial<PlanReading> = {}): PlanFacts['reading'] => ({
	status: 'done',
	reading: {
		kind: 'flat',
		scale,
		rooms,
		doors: [],
		furniture: [],
		wardrobes: [],
		windows: [],
		north: null,
		ratio: 2,
		...over
	}
});
const plan = (over: Partial<PlanFacts> = {}): PlanFacts => ({
	scale: null,
	rooms: null,
	measures: [],
	reading: reading(),
	...over
});
const bed = piece('Säng', 180, 200);

describe('estimateFor', () => {
	it("answers from AI's reading alone", () => {
		expect(estimateFor([bed], [plan()], true)).toEqual({ left: [] });
		expect(estimateFor([piece('Bänk', 420, 50)], [plan()], true)).toEqual({ left: ['Bänk'] });
	});

	it("lets the household's scale and rooms win over AI's", () => {
		// Half as large: 2 × 2 m rooms.
		const own = { ...scale, length_cm: 200, ratio: 2 };
		const long = piece('Bänk', 300, 50);
		expect(estimateFor([long], [plan()], true)).toEqual({ left: [] });
		expect(estimateFor([long], [plan({ scale: own })], true)).toEqual({ left: ['Bänk'] });
		const small = [{ name: 'Sovrum', x1: 0, y1: 0, x2: 0.1, y2: 0.1 }];
		expect(estimateFor([bed], [plan({ rooms: small })], true)).toEqual({ left: ['Säng'] });
	});

	it('lets what is measured win over both, also without a scale', () => {
		const wide = (width_cm: number) => ({
			plan_url: 'https://example.com/plan.png',
			room: 'Vardagsrum',
			x: 0.75,
			y: 0.5,
			width_cm,
			length_cm: null,
			height_cm: null,
			width_ok: true,
			length_ok: false
		});
		const bench = piece('Bänk', 420, 50);
		expect(estimateFor([bench], [plan({ measures: [wide(450)] })], true)).toEqual({ left: [] });
		const own = { ...scale, ratio: 2 };
		const narrow = plan({ scale: own, rooms, measures: [wide(150)] });
		expect(estimateFor([bed], [narrow], true)).toEqual({ left: ['Säng'] });
		const noScale = plan({ reading: reading({ scale: null }), measures: [wide(450)] });
		expect(estimateFor([bench], [noScale], true)).toEqual({ left: [] });
	});

	it('answers without AI once scale and rooms are set by hand', () => {
		const byHand = plan({ scale: { ...scale, ratio: 2 }, rooms, reading: { status: 'none' } });
		expect(estimateFor([bed], [byHand], false)).toEqual({ left: [] });
	});

	it('says why there is no answer', () => {
		const reasonOf = (facts: PlanFacts, canRead = true) => estimateFor([bed], [facts], canRead);
		expect(reasonOf(plan({ reading: { status: 'none' } }))).toEqual({ reason: 'unread' });
		expect(reasonOf(plan({ reading: { status: 'none' } }), false)).toEqual({ reason: 'no_scale' });
		expect(reasonOf(plan({ reading: { status: 'failed', again: false } }))).toEqual({
			reason: 'no_scale'
		});
		expect(reasonOf(plan({ reading: reading({ scale: null }) }))).toEqual({ reason: 'no_scale' });
		expect(reasonOf(plan({ reading: reading({ rooms: [] }) }))).toEqual({ reason: 'no_rooms' });
		expect(reasonOf(plan({ reading: reading({ ratio: null }) }))).toEqual({ reason: 'no_shape' });
		expect(
			reasonOf(plan({ reading: reading({ kind: 'tilted', scale: null, rooms: [] }) }))
		).toEqual({ reason: 'tilted' });
	});

	it('says nothing without furniture or a plan', () => {
		expect(estimateFor([], [plan()], true)).toBeNull();
		expect(estimateFor([bed], [], true)).toBeNull();
	});

	it('keeps wardrobes and the floor by a door free', () => {
		const wide = piece('Bänk', 390, 380);
		expect(estimateFor([wide], [plan()], true)).toEqual({ left: [] });
		const wardrobes = [{ name: 'Sovrum', x1: 0, y1: 0, x2: 1, y2: 0.15 }];
		expect(estimateFor([wide], [plan({ reading: reading({ wardrobes }) })], true)).toEqual({
			left: ['Bänk']
		});
		// One door between the two rooms, which takes floor in both.
		const doors = [{ x: 0.5, y: 0.5 }];
		expect(estimateFor([wide], [plan({ reading: reading({ doors }) })], true)).toEqual({
			left: ['Bänk']
		});
	});

	it('counts two floors together, but not the same home drawn twice', () => {
		const one = [{ name: 'Rum', x1: 0, y1: 0, x2: 0.25, y2: 0.5 }];
		const upstairs = [{ ...one[0], name: 'Rum uppe' }];
		const boxes = [piece('Låda', 190, 190), piece('Kista', 190, 180)];
		expect(estimateFor(boxes, [plan({ rooms: one }), plan({ rooms: upstairs })], true)).toEqual({
			left: []
		});
		expect(estimateFor(boxes, [plan({ rooms: one }), plan({ rooms: one })], true)).toEqual({
			left: ['Kista']
		});
	});

	it('waits with a no while another plan is still to be read', () => {
		const small = [{ name: 'Rum', x1: 0, y1: 0, x2: 0.1, y2: 0.1 }];
		const unread = plan({ reading: { status: 'none' } });
		expect(estimateFor([bed], [plan({ rooms: small }), unread], true)).toEqual({
			reason: 'unread'
		});
		expect(estimateFor([bed], [plan({ rooms: small }), unread], false)).toEqual({ left: ['Säng'] });
		expect(estimateFor([bed], [plan(), unread], true)).toEqual({ left: [] });
	});
});
