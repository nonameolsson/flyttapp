import { describe, expect, it } from 'vitest';
import type { Room } from '#lib/furniture.ts';
import { eyeIn, homeModel } from './plan-model.ts';
import {
	ahead,
	alongWay,
	clearance,
	facesWall,
	fly,
	lengthOf,
	roomUnder,
	routeTo,
	sharesOfLight,
	slide,
	standing,
	standNear,
	tiltWithin,
	turnFrom,
	walkMs,
	type Pose
} from './plan-walk.ts';

// A drawing 10 m wide and 10 m high; a made-up home.
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
const build = (rooms: Room[], doors: [number, number][], closets: Room[] = []) =>
	homeModel(
		rooms,
		doors.map(([x, y]) => ({ x: x / 10, y: y / 10 })),
		1000,
		1,
		closets
	)!;
/** A kitchen over a hall with a bedroom beside it, a balcony, and a store with no door. */
const home = build(
	[
		room('Kök', 1, 1, 4, 4),
		room('Hall', 1, 4.1, 4, 6),
		room('Sovrum', 4.1, 4.1, 8, 8),
		room('Balkong', 4.1, 8.15, 8, 9.5),
		room('Förråd', 1, 6.1, 3, 8)
	],
	[
		[2.5, 4.05],
		[4.05, 5],
		[6, 8.07],
		[1, 5]
	]
);
const [KITCHEN, HALL, BEDROOM, BALCONY, STORE] = [0, 1, 2, 3, 4];

describe('where one can stand', () => {
	it('knows the room under a spot, and that a wall is none', () => {
		expect(roomUnder(home, { x: 2, z: 2 })).toBe(KITCHEN);
		expect(roomUnder(home, { x: 6, z: 9 })).toBe(BALCONY);
		expect(roomUnder(home, { x: 2.5, z: 4.05 })).toBeNull();
	});

	it('leaves no room in walls, outside the home or in the front door', () => {
		expect(clearance(home, { x: 2.5, z: 2.5 })).toBeGreaterThan(1);
		expect(clearance(home, { x: 1.5, z: 4.05 })).toBe(0);
		expect(clearance(home, { x: -3, z: 2 })).toBe(0);
		expect(clearance(home, { x: 0.9, z: 5 })).toBe(0);
		expect(clearance(home, { x: 2.5, z: 4.05 })).toBeGreaterThan(0.3);
	});

	it('finds space beside a wall, in the same room', () => {
		const at = standNear(home, { x: 1.02, z: 3.98 })!;
		expect(roomUnder(home, at)).toBe(KITCHEN);
		expect(clearance(home, at)).toBeGreaterThanOrEqual(0.5);
		expect(standNear(home, { x: 2, z: 2 })).toEqual({ x: 2, z: 2 });
	});
});

describe('a step', () => {
	it('stops at a wall and goes on along it', () => {
		const by = { x: 1.25, z: 2 };
		expect(slide(home, by, -0.1, 0)).toBe(by);
		const along = slide(home, by, -0.1, 0.1);
		expect(along.x).toBe(1.25);
		expect(along.z).toBeCloseTo(2.1);
	});

	it('leads away from a wall that is already too close', () => {
		expect(slide(home, { x: 1.1, z: 2 }, 0.05, 0).x).toBeCloseTo(1.15);
	});

	it('goes through a door but never through a wall, whichever way it is taken', () => {
		// Down, out of the kitchen.
		expect(roomUnder(home, ahead(home, { x: 2.5, z: 3 }, Math.PI, 2))).toBe(HALL);
		expect(roomUnder(home, ahead(home, { x: 1.5, z: 3 }, Math.PI, 2))).toBe(KITCHEN);
		for (let way = 0; way < 64; way++) {
			const at = ahead(home, { x: 2, z: 7 }, (way * Math.PI) / 32, 20);
			expect(roomUnder(home, at)).toBe(STORE);
		}
		// Out through the front door, and over the balcony's rail.
		expect(ahead(home, { x: 2, z: 5 }, -Math.PI / 2, 5).x).toBeGreaterThan(1.1);
		expect(roomUnder(home, ahead(home, { x: 6, z: 9 }, Math.PI, 5))).toBe(BALCONY);
	});

	it('ends before the wall is all that is seen, and a door is no wall', () => {
		const at = ahead(home, { x: 1.5, z: 2 }, 0, 9);
		expect(facesWall(home, at, 0)).toBe(true);
		expect(clearance(home, at)).toBeGreaterThan(0.4);
		expect(facesWall(home, { x: 2.5, z: 3.6 }, Math.PI)).toBe(false);
		expect(facesWall(home, { x: 1.4, z: 3.6 }, Math.PI)).toBe(true);
	});

	it('goes backwards too', () => {
		expect(ahead(home, { x: 2.5, z: 2 }, 0, -1).z).toBeCloseTo(3);
	});
});

describe('the way to another room', () => {
	it('goes through the doors and is never in a wall', () => {
		for (const [from, to] of [
			[KITCHEN, BEDROOM],
			[KITCHEN, BALCONY],
			[BALCONY, HALL]
		]) {
			const [a, b] = [eyeIn(home.floors[from], 1), eyeIn(home.floors[to], 2)];
			const way = routeTo(home, a, b)!;
			expect(way[0]).toMatchObject({ x: a.x, z: a.z });
			expect(way.at(-1)).toMatchObject({ x: b.x, z: b.z });
			for (const at of way) expect(clearance(home, at)).toBeGreaterThan(0.1);
			for (const [i, at] of way.entries())
				if (i) expect(Math.hypot(at.x - way[i - 1].x, at.z - way[i - 1].z)).toBeLessThan(0.07);
		}
	});

	it('has none to a room without a door', () => {
		expect(routeTo(home, { x: 2, z: 2 }, { x: 2, z: 7 })).toBeNull();
	});

	it('takes the door that was chosen', () => {
		const two = build(
			[room('Kök', 1, 1, 9, 4), room('Sal', 1, 4.1, 9, 8)],
			[
				[2, 4.05],
				[8, 4.05]
			]
		);
		const [from, to] = [
			{ x: 3, z: 3 },
			{ x: 3, z: 5 }
		];
		const through = (way: { x: number; z: number }[]) => way.find(({ z }) => z > 4.05)!.x;
		expect(through(routeTo(two, from, to)!)).toBeLessThan(3);
		expect(through(routeTo(two, from, to, { x: 8, z: 4.05 })!)).toBeGreaterThan(7);
	});

	it('takes longer the further it is, up to a limit', () => {
		const short = [
			{ x: 0, z: 0 },
			{ x: 1, z: 0 }
		];
		const long = [
			{ x: 0, z: 0 },
			{ x: 40, z: 0 }
		];
		expect(lengthOf(short)).toBe(1);
		expect(walkMs(short)).toBeLessThan(walkMs(long));
		expect(walkMs(long)).toBeLessThan(3000);
	});
});

describe('what is seen on the way', () => {
	const east = Array.from({ length: 101 }, (_, i) => ({ x: i * 0.05, z: 0 }));

	it('begins and ends as it was and will be', () => {
		expect(alongWay(east, 0, 0.3, 2)).toMatchObject({ x: 0, heading: 0.3 });
		const end = alongWay(east, 1, 0.3, 2);
		expect(end.x).toBeCloseTo(5);
		expect(end.heading).toBeCloseTo(2);
	});

	it('looks almost where one is going, and not aside for a small difference', () => {
		// Looking up on the drawing while walking to the right.
		const turned = alongWay(east, 0.5, 0, 0).heading;
		expect(turned).toBeCloseTo((65 * Math.PI) / 180, 1);
		const close = Math.PI / 2 - 0.3;
		expect(alongWay(east, 0.5, close, close).heading).toBeCloseTo(close);
	});

	it('never jumps', () => {
		const way = routeTo(home, eyeIn(home.floors[KITCHEN], 0), eyeIn(home.floors[BALCONY], 1))!;
		let last = alongWay(way, 0, 0, 1);
		for (let i = 1; i <= 120; i++) {
			const next = alongWay(way, i / 120, 0, 1);
			expect(Math.hypot(next.x - last.x, next.z - last.z)).toBeLessThan(0.15);
			expect(Math.abs(next.heading - last.heading)).toBeLessThan(0.2);
			last = next;
		}
	});

	it('turns the shortest way around', () => {
		expect(turnFrom(0.1, 2 * Math.PI - 0.1)).toBeCloseTo(-0.2);
		expect(turnFrom(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
	});

	it('looks up and down within limits', () => {
		expect(tiltWithin(3)).toBeLessThan(1);
		expect(tiltWithin(-3)).toBeGreaterThan(-1);
	});

	it('is over the room before it goes down between the walls, both ways', () => {
		const above: Pose = { x: 0, y: 12, z: 9, heading: 0, pitch: -0.95, fov: 40, in: 0 };
		const inside = standing({ x: 3, z: 3 }, 1, 0, 68);
		for (let i = 0; i <= 50; i++) {
			for (const at of [fly(above, inside, i / 50), fly(inside, above, i / 50)]) {
				if (at.y < 2.5) expect(Math.hypot(at.x - 3, at.z - 3)).toBeLessThan(1);
			}
		}
		for (const [at, end] of [
			[fly(above, inside, 1), inside],
			[fly(inside, above, 0), inside],
			[fly(above, inside, 0), above],
			[fly(inside, above, 1), above]
		])
			for (const key of ['x', 'y', 'z', 'pitch', 'fov', 'in'] as const)
				expect(at[key]).toBeCloseTo(end[key]);
	});
});

describe('sharesOfLight', () => {
	const door = home.passages.find(({ rooms: [a, b] }) => a !== null && b !== null)!;
	const [a, b] = door.rooms as [number, number];
	const within = { x: (door.x1 + door.x2) / 2, z: (door.z1 + door.z2) / 2 };
	const of = (room: number, all: { room: number; share: number }[]) =>
		all.find((one) => one.room === room)?.share ?? 0;

	it('is half of each room in the doorway, whichever room one comes from', () => {
		expect(of(b, sharesOfLight(home, a, within))).toBeCloseTo(0.5);
		expect(of(a, sharesOfLight(home, b, within))).toBeCloseTo(0.5);
	});
	it('is all the own room away from its doors, and always adds up to one', () => {
		expect(sharesOfLight(home, a, { x: 50, z: 50 })[0]).toEqual({ room: a, share: 1 });
		expect(sharesOfLight(home, a, null)).toEqual([{ room: a, share: 1 }]);
		for (const room of home.floors.keys()) {
			const all = sharesOfLight(home, room, within);
			expect(all.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1);
		}
	});
});
