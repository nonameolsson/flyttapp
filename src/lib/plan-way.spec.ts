import { describe, expect, it } from 'vitest';
import type { Point, Room } from '#lib/furniture.ts';
import { homeModel } from './plan-model.ts';
import {
	carry,
	comesIn,
	leastSide,
	likelyFront,
	lineTo,
	posesOf,
	wayTo,
	type Narrow
} from './plan-way.ts';

// A drawing 10 m wide and 10 m high; made-up homes.
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
type At = [x: number, y: number, cm?: number];
const build = (rooms: Room[], doors: At[], wardrobes: Room[] = []) =>
	homeModel(
		rooms,
		doors.map(([x, y, width_cm]): Point & { width_cm?: number } => ({
			x: x / 10,
			y: y / 10,
			width_cm
		})),
		1000,
		1,
		wardrobes
	)!;
const widthsOf = (doors: At[]) =>
	new Map(doors.flatMap(([, , cm], i) => (cm ? [[i, cm] as const] : [])));
const piece = (width_cm: number, depth_cm: number, height_cm: number, name = 'Sak') => ({
	name,
	width_cm,
	depth_cm,
	height_cm
});

/** A hall 5 m long and `deep` across, its front door at one end, and a bedroom beside it. */
const flat = (deep: number, front: number | undefined = 90, inner: number | undefined = 90) => {
	const rooms = [room('Hall', 1, 1, 6, 1 + deep), room('Sovrum', 1, 1.1 + deep, 6, 5.1 + deep)];
	const doors: At[] = [
		[0.9, 1 + deep / 2, front],
		[4, 1.05 + deep, inner]
	];
	const home = build(rooms, doors);
	const go = (what: ReturnType<typeof piece>) => {
		const way = wayTo(home, 1, likelyFront(home), widthsOf(doors), leastSide(what))!;
		return carry(way, what);
	};
	return { home, doors, go };
};

describe('likelyFront', () => {
	it('is a door out of the hall before one out of another room', () => {
		const rooms = [room('Kök', 1, 1, 4, 4), room('Hall', 4.1, 1, 7, 4)];
		const doors: At[] = [
			[2, 0.9],
			[4.05, 2],
			[7.1, 2]
		];
		expect(likelyFront(build(rooms, doors))).toBe(2);
		expect(likelyFront(build(rooms, doors.slice(0, 2)))).toBe(0);
	});

	it('is never a door to a balcony or between two rooms', () => {
		const rooms = [room('Vardagsrum', 1, 2.2, 6, 6), room('Balkong', 1, 1, 6, 2)];
		expect(likelyFront(build(rooms, [[3, 2.1]]))).toBeNull();
		expect(likelyFront(build([room('Balkong', 1, 1, 6, 2)], [[3, 0.9]]))).toBeNull();
	});
});

describe('wayTo', () => {
	it('goes from the front door through the doors in order', () => {
		const { home, doors } = flat(1.5);
		const way = wayTo(home, 1, 0, widthsOf(doors))!;
		expect(way.from).toBe('door');
		expect(way.doors.map(({ passage }) => passage.door)).toEqual([0, 1]);
		expect(way.points[0].x).toBeLessThan(1);
		expect(way.points.at(-1)!.z).toBeGreaterThan(3);
		expect(way.points.length).toBeLessThan(12);
	});

	it('knows the narrowest place: a door, or the hall itself', () => {
		const wide = flat(1.5, 90, 70);
		expect(wayTo(wide.home, 1, 0, widthsOf(wide.doors))!.narrowest).toMatchObject({
			kind: 'door',
			door: 1,
			cm: 70
		});
		const tight = flat(0.75);
		const narrowest = wayTo(tight.home, 1, 0, widthsOf(tight.doors))!.narrowest as Narrow;
		expect(narrowest).toMatchObject({ kind: 'room', room: 0 });
		expect(Math.abs(narrowest.cm - 75)).toBeLessThanOrEqual(5);
	});

	it('counts wardrobes in the hall', () => {
		const rooms = [room('Hall', 1, 1, 6, 2.5), room('Sovrum', 1, 2.6, 6, 6)];
		const doors: At[] = [
			[0.9, 2.2],
			[5.5, 2.55]
		];
		const home = build(rooms, doors, [room('Hall', 2, 1, 4, 1.8)]);
		const narrowest = wayTo(home, 1, 0, new Map())!.narrowest!;
		expect(narrowest.kind).toBe('room');
		expect(Math.abs(narrowest.cm - 70)).toBeLessThanOrEqual(5);
	});

	it('takes a door as 80 cm wide until it is measured', () => {
		const { home } = flat(1.5, undefined, undefined);
		const way = wayTo(home, 1, 0, new Map([[1, 72]]))!;
		expect(way.doors.map(({ cm, measured }) => [cm, measured])).toEqual([
			[80, false],
			[72, true]
		]);
	});

	it('goes another way round when a door is too narrow for the piece', () => {
		const rooms = [
			room('Hall', 1, 1, 3, 4),
			room('Kök', 3.1, 1, 6, 4),
			room('Sovrum', 1, 4.1, 6, 8)
		];
		const doors: At[] = [
			[0.9, 2],
			[2, 4.05, 60],
			[3.05, 2],
			[5, 4.05]
		];
		const home = build(rooms, doors);
		const through = (least: number) =>
			wayTo(home, 2, 0, widthsOf(doors), least)!.doors.map(({ passage }) => passage.door);
		expect(through(50)).toEqual([0, 1]);
		expect(through(70)).toEqual([0, 2, 3]);
		expect(through(90)).toEqual([0, 1]);
	});

	it('is null when no doors lead there, and starts in the hall without a front door', () => {
		const rooms = [room('Hall', 1, 1, 6, 2.5), room('Sovrum', 1, 2.6, 6, 6)];
		expect(wayTo(build(rooms, [[0.9, 2]]), 1, 0, new Map())).toBeNull();
		const way = wayTo(build(rooms, [[3, 2.55]]), 1, null, new Map())!;
		expect(way.from).toBe('hall');
		expect(way.doors).toHaveLength(1);
		const noHall = [room('Kök', 1, 1, 6, 2.5), room('Sovrum', 1, 2.6, 6, 6)];
		expect(wayTo(build(noHall, [[3, 2.55]]), 1, null, new Map())).toBeNull();
	});

	it('never crosses a balcony, but can end on one', () => {
		const rooms = [
			room('Hall', 1, 1, 3, 3),
			room('Balkong', 3.1, 1, 5, 3),
			room('Vardagsrum', 5.1, 1, 8, 3)
		];
		const home = build(rooms, [
			[0.9, 2],
			[3.05, 2],
			[5.05, 2]
		]);
		expect(wayTo(home, 2, 0, new Map())).toBeNull();
		expect(wayTo(home, 1, 0, new Map())).not.toBeNull();
	});

	it('goes on into a room that is open to the next', () => {
		const rooms = [room('Hall', 1, 1, 3, 3), room('Kök', 3, 1, 6, 3)];
		expect(wayTo(build(rooms, [[0.9, 2]]), 1, 0, new Map())!.doors).toHaveLength(1);
	});
});

describe('a wardrobe just inside a door', () => {
	const rooms = [room('Hall', 1, 1, 6, 4), room('Sovrum', 1, 4.1, 6, 8)];
	const doors: At[] = [
		[0.9, 2.5, 100],
		[3, 4.05, 90]
	];
	// It stands in front of 35 of the door's 90 cm.
	const home = build(rooms, doors, [room('Sovrum', 1, 4.1, 2.9, 4.7)]);
	const way = wayTo(home, 1, 0, widthsOf(doors))!;

	it('is the narrowest place, with its room', () => {
		expect(way.narrowest).toMatchObject({ kind: 'door', door: 1, wardrobe: 1 });
		expect(Math.abs(way.narrowest!.cm - 55)).toBeLessThanOrEqual(3);
	});

	it('stops what is wider than what is left, also a cube', () => {
		expect(carry(way, piece(60, 60, 60))).toMatchObject({
			level: 'no',
			stop: { kind: 'door', door: 1, wardrobe: 1 }
		});
		expect(carry(way, piece(45, 45, 45)).level).toBe('ok');
	});

	it('is no matter when it stands beside the door or far into the room', () => {
		for (const wardrobe of [room('Sovrum', 1, 4.1, 2.5, 4.7), room('Sovrum', 1, 7.4, 6, 8)]) {
			const other = wayTo(build(rooms, doors, [wardrobe]), 1, 0, widthsOf(doors))!;
			expect(other.doors.map(({ cm }) => cm)).toEqual([100, 90]);
		}
	});
});

describe('a balcony or patio as the way in', () => {
	const rooms = [room('Uteplats', 1, 1, 6, 2.4), room('Vardagsrum', 1, 2.5, 6, 6)];
	const home = build(rooms, [
		[3, 2.45],
		[6.1, 4]
	]);
	it('lets a bookcase and a chair in', () => {
		const way = wayTo(home, 1, 0, new Map())!;
		expect(carry(way, piece(80, 30, 190)).level).toBe('ok');
		expect(carry(way, piece(45, 50, 85)).level).toBe('ok');
		expect(carry(way, piece(200, 120, 100)).level).toBe('no');
	});
	it('can be chosen, but not a door between two rooms', () => {
		expect(home.passages.map((passage) => comesIn(home, passage))).toEqual([true, true]);
		const inner = build([room('Hall', 1, 1, 3, 3), room('Kök', 3.1, 1, 6, 3)], [[3.05, 2]]);
		expect(comesIn(inner, inner.passages[0])).toBe(false);
	});
});

describe('guesses', () => {
	const narrowest = (front?: number, inner?: number) => {
		const { home } = flat(2, front ?? 80, inner ?? 80);
		const widths = new Map([front, inner].flatMap((cm, i) => (cm ? [[i, cm] as const] : [])));
		return wayTo(home, 1, 0, widths)!.narrowest;
	};
	it('never calls one of several unmeasured doors the narrowest', () => {
		expect(narrowest()).toBeNull();
		expect(narrowest(90)).toMatchObject({ door: 1, cm: 80, measured: false });
		expect(narrowest(75)).toMatchObject({ door: 0, cm: 75, measured: true });
	});
});

describe('lineTo', () => {
	it('ends at the side of the piece', () => {
		const { home, doors } = flat(1.5);
		const way = wayTo(home, 1, 0, widthsOf(doors))!;
		const end = lineTo(way, { x: 2, z: 5.5, wide: 1, deep: 0.6, turn: 0 }).at(-1)!;
		expect(Math.abs(end.x - 2)).toBeLessThanOrEqual(0.7);
		expect(Math.abs(end.z - 5.5)).toBeLessThanOrEqual(0.5);
		expect(Math.abs(end.x - 2) > 0.45 || Math.abs(end.z - 5.5) > 0.25).toBe(true);
	});
});

describe('posesOf', () => {
	it('tips a low piece on its side and its end, and lays a tall one down', () => {
		expect(posesOf(piece(190, 95, 80)).map(({ pose }) => pose)).toEqual(['stands', 'side', 'end']);
		expect(posesOf(piece(100, 60, 236)).map(({ pose }) => pose)).toEqual(['lying', 'lying']);
	});

	it('does not stand a sofa on its end that is higher than a door', () => {
		expect(posesOf(piece(220, 95, 80)).map(({ pose }) => pose)).toEqual(['stands', 'side']);
	});

	it('guesses the height from the name', () => {
		const sofa = { name: 'Soffa', width_cm: 220, depth_cm: 95 };
		expect(posesOf(sofa)[1]).toMatchObject({ long: 2.2, short: 0.8 });
	});
});

describe('carry', () => {
	it('lets a small table in as it stands, whatever its height', () => {
		expect(flat(1.5).go(piece(80, 60, 45))).toMatchObject({
			level: 'ok',
			pose: 'stands'
		});
	});

	it('says that a table only gets in on its side', () => {
		expect(flat(1.8).go(piece(160, 100, 74))).toMatchObject({
			level: 'ok',
			pose: 'side'
		});
	});

	it('says that a piece only gets in on its end when the hall is too narrow to turn it', () => {
		const sofa = piece(195, 85, 80);
		expect(flat(1, 90, 90).go(sofa)).toMatchObject({ pose: 'end' });
		expect(flat(1, 90, 90).go(sofa).level).not.toBe('no');
	});

	it('stops at a door that is narrower than the least side', () => {
		const { stop, level } = flat(1.5, 90, 70).go(piece(220, 95, 80));
		expect(level).toBe('no');
		expect(stop).toMatchObject({ kind: 'door', door: 1, cm: 70 });
	});

	it('says that a piece is too high when only that keeps it from being tipped', () => {
		const corner = piece(280, 210, 80);
		expect(leastSide(corner)).toBe(210);
		expect(flat(2.9, 90, 90).go(corner)).toMatchObject({ level: 'no', high: true });
		expect(flat(1.5, 90, 70).go(piece(220, 95, 80)).high).toBe(false);
	});

	it('is tight when a door has hardly more than the piece needs', () => {
		expect(flat(2.5, 90, 80).go(piece(120, 90, 78)).level).toBe('tight');
		expect(flat(2.5, 90, 84).go(piece(120, 90, 78)).level).toBe('ok');
	});

	it('stops where a long piece cannot be turned', () => {
		const long = piece(260, 95, 80);
		expect(flat(1.1).go(long)).toMatchObject({ level: 'no', stop: { kind: 'turn', room: 0 } });
		// The same piece has room to turn in a larger hall.
		expect(flat(2.9).go(long).level).not.toBe('no');
	});

	it('must have all of the piece in the room', () => {
		const rooms = [room('Hall', 1, 1, 6, 4), room('Bad', 1, 4.1, 2.2, 5.3)];
		const doors: At[] = [
			[0.9, 2.5, 90],
			[1.6, 4.05, 90]
		];
		const home = build(rooms, doors);
		const way = wayTo(home, 1, 0, widthsOf(doors))!;
		expect(carry(way, piece(230, 60, 60)).level).toBe('no');
		expect(carry(way, piece(60, 60, 85)).level).toBe('ok');
	});

	it('answers for a large home', () => {
		const rooms = [
			room('Hall', 4, 0.5, 5.2, 9.5),
			room('Sovrum', 5.3, 0.5, 9.5, 5),
			room('Kök', 5.3, 5.1, 9.5, 9.5),
			room('Vardagsrum', 0.5, 0.5, 3.9, 9.5)
		];
		const doors: At[] = [
			[4.6, 9.6],
			[5.25, 2],
			[5.25, 7],
			[3.95, 5]
		];
		const home = build(rooms, doors);
		const way = wayTo(home, 1, 0, new Map())!;
		const { level } = carry(way, piece(290, 95, 79));
		expect(level).toBe('no');
	});
});

describe('the sofa on the public page', () => {
	it('needs what the page says (Problems.svelte)', () => {
		const sofa = { name: 'Soffa', width_cm: 220, depth_cm: 90, height_cm: 85 };
		expect(leastSide(sofa)).toBe(85);
	});
});
