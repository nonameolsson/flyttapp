import { describe, expect, it } from 'vitest';
import {
	around,
	besideInRoom,
	inside,
	pieceUnder,
	placeLabels,
	twoRows
} from '#lib/plan-labels.ts';

const size = { x1: 0, y1: 0, x2: 300, y2: 300 };
const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });

describe('placeLabels', () => {
	it('puts a name under its piece, and elsewhere when something stands there', () => {
		const chair = box(100, 100, 120, 120);
		const label = { key: 'a', w: 60, h: 14, spots: around(chair, 60, 14) };
		expect(placeLabels([label], [chair], size).a).toEqual({ x: 80, y: 124 });
		const table = box(60, 121, 160, 200);
		expect(placeLabels([label], [chair, table], size).a).toEqual({ x: 80, y: 82 });
	});

	it('leaves out a name without a free place, unless it must be shown', () => {
		const chair = box(100, 100, 120, 120);
		const label = { key: 'a', w: 60, h: 14, spots: around(chair, 60, 14) };
		const all = box(0, 0, 300, 300);
		expect(placeLabels([label], [all], size)).toEqual({});
		expect(placeLabels([{ ...label, must: true }], [all], size)).toHaveProperty('a');
	});

	it('never puts two names on each other', () => {
		const chairs = [box(100, 100, 120, 120), box(125, 100, 145, 120)];
		const labels = chairs.map((chair, i) => ({
			key: String(i),
			w: 60,
			h: 14,
			spots: around(chair, 60, 14)
		}));
		const placed = placeLabels(labels, chairs, size);
		expect(Object.keys(placed)).toHaveLength(2);
		expect(Math.abs(placed[0].y - placed[1].y)).toBeGreaterThanOrEqual(14);
	});

	it('puts the size of a room where nothing stands, and nowhere in a small room', () => {
		const spots = inside(box(0, 0, 200, 200), 60, 14);
		const sofa = box(20, 150, 180, 200);
		expect(placeLabels([{ key: 'a', w: 60, h: 14, spots }], [sofa], size).a.y).toBe(4);
		expect(inside(box(0, 0, 50, 50), 60, 14)).toEqual([]);
	});

	it('never puts the size of a room over its middle, where its name is printed', () => {
		expect(inside(box(0, 0, 100, 40), 60, 14, 50)).toEqual([]);
		expect(inside(box(0, 0, 100, 60), 60, 14, 50)[0]).toEqual({ x: 20, y: 42 });
	});
});

describe('besideInRoom', () => {
	const rooms = [box(0, 0, 100, 100), box(105, 0, 200, 100)];
	const spotsOf = (piece: ReturnType<typeof box>, own: (typeof rooms)[0] | null) =>
		besideInRoom(piece, 50, 14, own, rooms);

	it('keeps a name in the room of its piece, also beside a wall', () => {
		expect(spotsOf(box(90, 40, 100, 50), rooms[0])[0]).toEqual({ x: 36, y: 38 });
	});

	it('never puts it in another room', () => {
		for (const { x, y } of spotsOf(box(90, 88, 100, 100), rooms[0])) {
			expect(x + 50 <= 105 || y >= 100).toBe(true);
		}
		// Outside the rooms there is place for what stands on a wall.
		expect(spotsOf(box(100, 90, 105, 100), null)).toContainEqual({ x: 77.5, y: 104 });
	});
});

it('splits a long name in two even rows', () => {
	expect(twoRows('Stor soffa med divan')).toEqual(['Stor soffa', 'med divan']);
	expect(twoRows('Hörnsoffa')).toBeNull();
});

describe('pieceUnder', () => {
	const piece = (id: string, name: string, width_cm: number, depth_cm: number) => ({
		piece: { id, name, width_cm, depth_cm } as never,
		place: { x: 0.5, y: 0.5, turn: 0 },
		arm: -1 as const
	});
	const under = (x: number, y: number, ...all: ReturnType<typeof piece>[]) =>
		pieceUnder({ x, y }, all, 1000, 1);

	it('is the smallest piece there, and a rug last', () => {
		const table = piece('table', 'Matbord', 160, 90);
		const chair = piece('chair', 'Stol', 45, 45);
		const rug = piece('rug', 'Matta', 50, 50);
		expect(under(500, 500, chair, table, rug)).toBe('chair');
		expect(under(560, 500, chair, table, rug)).toBe('table');
		expect(under(500, 500, table, rug)).toBe('table');
		expect(under(700, 500, table)).toBeNull();
	});

	it('is not a corner sofa in its bend', () => {
		const sofa = piece('sofa', 'Hörnsoffa', 300, 200);
		expect(under(600, 570, sofa)).toBeNull();
		expect(under(400, 570, sofa)).toBe('sofa');
	});
});
