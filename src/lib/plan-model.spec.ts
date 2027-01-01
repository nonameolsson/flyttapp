import { describe, expect, it } from 'vitest';
import type { Room } from '#lib/furniture.ts';
import {
	clearOf,
	distanceTo,
	eyeIn,
	firstHeading,
	fovInside,
	hasBack,
	hides,
	homeModel,
	kitchenUnits,
	inRoom,
	leavesOf,
	partsOf,
	spotsBeside,
	spotsIn,
	wallFaces,
	type Flat
} from './plan-model.ts';

// A drawing 10 m wide and 10 m high.
const room = (name: string, x1: number, y1: number, x2: number, y2: number): Room => ({
	name,
	x1: x1 / 10,
	y1: y1 / 10,
	x2: x2 / 10,
	y2: y2 / 10
});
const build = (rooms: Room[], doors: { x: number; y: number }[] = []) =>
	homeModel(
		rooms,
		doors.map(({ x, y }) => ({ x: x / 10, y: y / 10 })),
		1000,
		1
	)!;
const at = (boxes: Flat[], x: number, z: number) =>
	boxes.some((box) => x > box.x1 && x < box.x2 && z > box.z1 && z < box.z2);

describe('homeModel', () => {
	it('is nothing without rooms', () => {
		expect(homeModel([], [], 1000, 1)).toBeNull();
	});

	it('puts a wall around a room and between two rooms, as thick as the space', () => {
		const { walls } = build([room('Kök', 1, 1, 4, 4), room('Sovrum', 4.4, 1, 8, 4)]);
		expect(at(walls, 0.9, 2)).toBe(true);
		expect(at(walls, 0.7, 2)).toBe(false);
		for (const x of [4.05, 4.2, 4.35]) expect(at(walls, x, 2)).toBe(true);
		expect(at(walls, 2, 2)).toBe(false);
	});

	it('leaves rooms that touch open to each other', () => {
		const { walls } = build([room('Kök', 1, 1, 4, 4), room('Vardagsrum', 4, 1, 8, 5)]);
		expect(at(walls, 4, 2)).toBe(false);
		expect(at(walls, 3.99, 4.5)).toBe(true);
	});

	it('opens the wall at a door, all the way through and no wider', () => {
		const { walls, doors } = build(
			[room('Kök', 1, 1, 4, 4), room('Sovrum', 4.3, 1, 8, 4)],
			[{ x: 4.15, y: 2 }]
		);
		for (const x of [4.05, 4.25]) {
			expect(at(walls, x, 2)).toBe(false);
			expect(at(doors, x, 2)).toBe(true);
		}
		expect(at(walls, 4.15, 1.5)).toBe(true);
		expect(at(walls, 4.15, 2.5)).toBe(true);
	});

	it('makes a measured door as wide as it is', () => {
		const rooms = [room('Kök', 1, 1, 4, 4), room('Sovrum', 4.3, 1, 8, 4)];
		const wide = (width_cm: number | null) => {
			const { doors, passages } = homeModel(rooms, [{ x: 0.415, y: 0.2, width_cm }], 1000, 1)!;
			expect(passages).toMatchObject([{ door: 0, rooms: [0, 1] }]);
			return doors[0].z2 - doors[0].z1;
		};
		expect(wide(120)).toBeCloseTo(1.2);
		expect(wide(null)).toBeCloseTo(0.8);
	});

	it('opens an outer wall, and ignores a door that no wall is near', () => {
		const rooms = [room('Hall', 1, 1, 7, 7)];
		expect(at(build(rooms, [{ x: 3, y: 0.9 }]).walls, 3, 0.9)).toBe(false);
		expect(build(rooms, [{ x: 4, y: 4 }]).doors).toEqual([]);
	});

	it('keeps a door by a corner inside its room', () => {
		const { doors } = build([room('Hall', 1, 1, 7, 7)], [{ x: 1.1, y: 0.9 }]);
		expect(Math.min(...doors.map((door) => door.x1))).toBeCloseTo(1);
	});

	it('has a rail around a balcony, but a wall towards the home and around a glazed one', () => {
		const { walls } = build([room('Balkong', 1, 1, 4, 2), room('Vardagsrum', 1, 2.2, 6, 6)]);
		const rails = walls.filter((wall) => wall.rail);
		expect(at(rails, 2, 0.9)).toBe(true);
		expect(at(rails, 2, 2.1)).toBe(false);
		expect(at(walls, 2, 2.1)).toBe(true);
		const glazed = build([room('Inglasad balkong', 1, 1, 4, 2)]);
		expect(glazed.walls.some((wall) => wall.rail)).toBe(false);
	});

	it('knows which rooms a door joins, and which are open to each other', () => {
		const { ways, doors } = build(
			[room('Kök', 1, 1, 4, 4), room('Sovrum', 4.3, 1, 8, 4), room('Hall', 1, 4, 4, 6)],
			[
				{ x: 4.15, y: 2 },
				{ x: 2, y: 6.1 }
			]
		);
		expect(ways.map((way) => way.rooms)).toEqual([
			[0, 1],
			[0, 2]
		]);
		expect(ways[0].x).toBeCloseTo(4.15);
		expect(ways[1]).toMatchObject({ x: 2.5, z: 4 });
		expect(doors.map((door) => door.across)).toEqual(['x', 'z']);
	});

	describe('space that no room has', () => {
		// Wardrobes 0.7 m deep between the hall and the bedroom, whose door is in the hall's wall.
		const rooms = [room('Hall', 1, 1, 5, 4), room('Sovrum', 1, 4.7, 5.3, 8)];

		it('goes to the room its door leads to, up to a wall by the other one', () => {
			const { extras, walls, doors, ways } = build(rooms, [{ x: 3, y: 4.05 }]);
			expect(extras).toHaveLength(1);
			expect(extras[0].room).toBe(1);
			expect(extras[0].z1).toBeCloseTo(4.1);
			expect(extras[0].z2).toBeCloseTo(4.7);
			// To the bedroom's own corner, though the hall ends before it.
			expect(extras[0].x2).toBeCloseTo(5.3);
			expect(at(walls, 2, 4.05)).toBe(true);
			expect(at(doors, 3, 4.05)).toBe(true);
			for (const z of [4.2, 4.65]) expect(at(walls, 3, z)).toBe(false);
			expect(ways.map((way) => way.rooms)).toEqual([[0, 1]]);
		});

		it('goes to the larger room without a door, but never to a bathroom', () => {
			expect(build(rooms).extras.map((extra) => extra.room)).toEqual([1]);
			const bath = [room('Kök', 1, 1, 5, 3), room('Badrum', 1, 3.7, 5, 8)];
			expect(build(bath).extras.map((extra) => extra.room)).toEqual([0]);
		});

		it('is the rest of a hall that is not a rectangle, also beside another room', () => {
			const { extras, ways } = build(
				[room('Hall', 5, 1, 7, 6), room('Kök', 1, 3, 3.6, 8), room('WC', 3.7, 3, 4.9, 4)],
				[{ x: 3.65, y: 5 }]
			);
			expect(extras).toHaveLength(1);
			expect(extras[0]).toMatchObject({ room: 0, x2: 5 });
			expect(extras[0].z1).toBeCloseTo(4.1);
			expect(ways.map((way) => way.rooms)).toContainEqual([1, 0]);
		});

		it('is left alone when it is wide, or outside', () => {
			const apart = (gap: number) => [room('Hall', 1, 1, 5, 3), room('Sovrum', 1, 3 + gap, 5, 8)];
			expect(build(apart(1.3)).extras).toEqual([]);
			expect(build(apart(1.3), [{ x: 3, y: 3.05 }]).extras).toHaveLength(1);
			expect(build(apart(2.2), [{ x: 3, y: 3.05 }]).extras).toEqual([]);
			expect(build([room('Balkong', 1, 1, 4, 3), room('Uteplats', 1, 3.7, 4, 6)]).extras).toEqual(
				[]
			);
		});

		it('holds furniture that shows from inside its room', () => {
			const { extras } = build(rooms, [{ x: 3, y: 4.05 }]);
			const place = { x: 0.3, y: 0.44, turn: 0 };
			expect(inRoom(place, 1, rooms, extras, 1000, 1)).toBe(true);
			expect(inRoom(place, 0, rooms, extras, 1000, 1)).toBe(false);
			expect(inRoom({ ...place, y: 0.2 }, 0, rooms, extras, 1000, 1)).toBe(true);
		});
	});

	it('never has two walls in the same place', () => {
		const { walls } = build([
			room('Kök', 1, 1, 4, 4),
			room('Sovrum', 4.1, 1, 8, 4),
			room('Hall', 1, 4.1, 8, 6)
		]);
		for (const [i, a] of walls.entries()) {
			for (const b of walls.slice(i + 1)) {
				expect(a.x1 < b.x2 && b.x1 < a.x2 && a.z1 < b.z2 && b.z1 < a.z2).toBe(false);
			}
		}
	});
});

describe('partsOf', () => {
	it('is as high as the household has written', () => {
		for (const [name, height_cm] of [
			['Soffa', 95],
			['Soffa', 40],
			['Säng', 45],
			['Säng', 120],
			['Stol', 100],
			['Matbord', 3],
			['Golvlampa', 20],
			['Byrå', 110]
		] as const) {
			const parts = partsOf({ name, width_cm: 120, depth_cm: 80, height_cm });
			const top = Math.max(
				...parts.filter(({ width }) => width !== 1.02).map((p) => p.up + p.height)
			);
			expect(top, name).toBeCloseTo(height_cm / 100);
			for (const part of parts) expect(part.height).toBeGreaterThan(0);
		}
	});

	const top = (name: string) =>
		Math.max(
			...partsOf({ name, width_cm: 120, depth_cm: 80 }).map((part) => part.up + part.height)
		);

	it('guesses the height from the name', () => {
		expect(top('Bokhylla')).toBeCloseTo(1.9);
		expect(top('Matta')).toBeCloseTo(0.02);
		expect(top('Soffbord')).toBeCloseTo(0.45);
		expect(top('Soffa')).toBeCloseTo(0.8);
		expect(top('Något annat')).toBeCloseTo(0.75);
	});

	it('reads the whole word, and what a piece is before what it stands at', () => {
		for (const name of ['Tvåsitssoffa', 'Tresitssoffa', 'Fåtölj', 'Armchair']) {
			expect(top(name)).toBeCloseTo(0.8);
		}
		for (const name of ['Skrivbordsstol', 'Matbordsstol', 'Stol 2', 'Desk chair']) {
			expect(top(name)).toBeCloseTo(0.85);
			expect(partsOf({ name, width_cm: 45, depth_cm: 45 })).toHaveLength(6);
		}
		for (const name of ['TV-bänk', 'Tvbänk', 'Bänk', 'TV']) expect(top(name)).toBeCloseTo(0.5);
		expect(top('Tvättmaskin')).toBeCloseTo(0.85);
		expect(top('Skrivbord')).toBeCloseTo(0.74);
		expect(top('Golvlampa')).toBeCloseTo(1.5);
		expect(top('Bordslampa')).toBeCloseTo(0.5);
		expect(top('Spegel')).toBeCloseTo(1.7);
	});

	it('gives a back to what has one', () => {
		expect(['Soffa', 'Säng', 'Kontorsstol'].every(hasBack)).toBe(true);
		expect(['Matbord', 'Byrå', 'Golvlampa', 'Något'].some(hasBack)).toBe(false);
	});

	it('never reaches outside the size the household gave', () => {
		for (const name of ['Soffa', 'Säng', 'Stol', 'Matbord', 'Byrå', 'Golvlampa']) {
			for (const size of [10, 90, 600]) {
				for (const part of partsOf({ name, width_cm: size, depth_cm: 40 })) {
					expect(Math.abs(part.x) + part.width / 2).toBeLessThanOrEqual(size / 200 + 1e-9);
					expect(Math.abs(part.z) + part.depth / 2).toBeLessThanOrEqual(0.2 + 1e-9);
				}
			}
		}
	});
});

describe('where to look from', () => {
	const flat = { x1: 0, x2: 4, z1: 0, z2: 6 };

	it('stands with its back to the wall, inside the room, whichever way it looks', () => {
		expect(eyeIn(flat, 0)).toMatchObject({ x: 2, z: 5.8 });
		for (let heading = 0; heading < 7; heading += 0.3) {
			const { x, z } = eyeIn(flat, heading);
			expect(x > 0 && x < 4 && z > 0 && z < 6).toBe(true);
		}
	});

	it('steps in facing as many openings as can be, and else along the room', () => {
		const quarter = Math.PI / 2;
		expect(firstHeading(flat)).toBe(0);
		expect(firstHeading({ ...flat, x2: 9 })).toBe(quarter);
		// One in the wall behind, and one more to the right.
		const [down, right] = [
			{ x: 2, z: 6.1 },
			{ x: 4.1, z: 3 }
		];
		expect(firstHeading(flat, [down])).toBeCloseTo(2 * quarter);
		// In view from both ways, or from one only on a narrow screen.
		expect(firstHeading(flat, [right], 1)).toBe(0);
		expect(firstHeading(flat, [right], 0.5)).toBeCloseTo(quarter);
		// Both are seen from the far end.
		expect(firstHeading(flat, [down, right], 1)).toBeCloseTo(2 * quarter);
		// One that something stands in front of does not count.
		expect(firstHeading(flat, [down, right], 0.5, (_, at) => at === down)).toBeCloseTo(quarter);
	});
	it('goes on through a door as one walked in, or towards the next door', () => {
		const flat = { x1: 0, x2: 4, z1: 0, z2: 6 };
		const quarter = Math.PI / 2;
		const [up, right, down] = [
			{ x: 2, z: 0 },
			{ x: 4, z: 3 },
			{ x: 2, z: 6 }
		];
		const from = (through: typeof up, others: (typeof up)[], wide = 1) =>
			firstHeading(flat, [through, ...others], wide, () => false, through);
		// The door one came through is no way on.
		expect(from(up, [])).toBeCloseTo(2 * quarter);
		expect(from(up, [down])).toBeCloseTo(2 * quarter);
		expect(Math.cos(from(down, [up]))).toBeCloseTo(1);
		// One at the side is turned to, no more than is needed.
		const aside = from(up, [right], 0.4);
		expect(aside).toBeGreaterThan(quarter * 0.5);
		expect(aside).toBeLessThan(2 * quarter);
	});

	it('steps back further on a narrow screen, and no further than a wide home needs', () => {
		const far = (heading: number, aspect: number) => distanceTo(flat, heading, 1.1, 40, aspect);
		expect(far(0, 0.6)).toBeGreaterThan(far(0, 1.6));
		// Turned so that its long side lies along the picture.
		expect(far(Math.PI / 2, 3)).toBeLessThan(far(0, 3));
	});

	it('steps back for whole walls on the far side, without a jump while the home is turned', () => {
		const far = (heading: number, tall: number) => distanceTo(flat, heading, 1.1, 40, 1.2, 1, tall);
		expect(far(0.4, 2.4)).toBeGreaterThan(far(0.4, 1.1));
		for (let heading = 0; heading < Math.PI * 2; heading += 0.02)
			expect(Math.abs(far(heading + 0.02, 2.4) - far(heading, 2.4))).toBeLessThan(0.2);
	});

	it('never shows a room wider than 82 degrees', () => {
		const wide = (aspect: number) =>
			(Math.atan(Math.tan((fovInside(aspect) * Math.PI) / 360) * aspect) * 360) / Math.PI;
		expect(fovInside(0.8)).toBe(68);
		for (const aspect of [0.8, 1.6, 3.3]) expect(wide(aspect)).toBeLessThan(82.001);
	});

	it('sees the ground behind a low wall only from high enough', () => {
		const wall = { x1: 0, x2: 4, z1: 5, z2: 5.1 };
		expect(hides(wall, 1.1, { x: 2, y: 3, z: 8 }, { x: 2, z: 4 })).toBe(true);
		expect(hides(wall, 1.1, { x: 2, y: 3, z: 8 }, { x: 2, z: 1 })).toBe(false);
		expect(hides(wall, 1.1, { x: 2, y: 9, z: 6 }, { x: 2, z: 4 })).toBe(false);
		expect(hides(wall, 1.1, { x: 6, y: 3, z: 8 }, { x: 6, z: 4 })).toBe(false);
	});

	it('puts a name on its own floor first in the middle, or outside the home', () => {
		expect(spotsIn(flat)[0]).toEqual({ x: 2, z: 3 });
		expect(at([flat], spotsIn(flat)[24].x, spotsIn(flat)[24].z)).toBe(true);
		const balcony = { x1: 4.1, x2: 5, z1: 1, z2: 3 };
		const beside = spotsBeside(balcony, [flat, balcony]);
		expect(beside.length).toBeGreaterThan(0);
		for (const { x, z } of beside) expect(at([flat, balcony], x, z)).toBe(false);
	});

	it('tries the middle of the room first, and is beside no other room near its corners', () => {
		const [left, right] = [
			{ x1: 0, x2: 4, z1: 0, z2: 3 },
			{ x1: 4.1, x2: 6, z1: 0, z2: 3 }
		];
		const beside = spotsBeside(left, [left, right]);
		expect(beside[0]).toEqual({ x: 2, z: -0.4, isNearest: true });
		for (const { x, isNearest } of beside) expect(isNearest).toBe(x < 4.1);
		// Past the other room, and so last.
		expect(beside.at(-1)).toMatchObject({ isNearest: false });
	});
});

describe('wallFaces', () => {
	const home = build([room('Kök', 1, 1, 4, 4), room('Sovrum', 4.4, 1, 8, 4)], [{ x: 4.2, y: 2 }]);
	const length = (faces: ReturnType<typeof wallFaces>) =>
		faces.reduce((sum, { from, to }) => sum + to - from, 0);

	it('gives each room its own side of every wall, with the door left open', () => {
		const faces = wallFaces(home);
		const kitchen = faces.filter((face) => face.room === 0);
		expect(length(kitchen.filter(({ part }) => part === 'whole'))).toBeCloseTo(12 - 0.8);
		expect(length(kitchen.filter(({ part }) => part === 'door'))).toBeCloseTo(0.8);
		// The wall between them is looked at from both sides.
		expect(faces.some((f) => f.room === 0 && f.across === 'x' && f.at === 4 && f.into === -1)).toBe(
			true
		);
		expect(
			faces.some(
				(f) => f.room === 1 && f.across === 'x' && Math.abs(f.at - 4.4) < 1e-6 && f.into === 1
			)
		).toBe(true);
	});

	it('goes on below and above a window', () => {
		// In the outer wall at the top, 2 m wide.
		const glass = { x1: 0.15, y1: 0.1, x2: 0.35, y2: 0.1 };
		const faces = wallFaces(homeModel([room('Kök', 1, 1, 4, 4)], [], 1000, 1, [], [glass])!);
		const [low, high] = (['sill', 'head'] as const).map((part) =>
			length(faces.filter((face) => face.part === part))
		);
		expect(low).toBeGreaterThan(0.5);
		expect(high).toBeCloseTo(low);
		expect(length(faces.filter(({ part }) => part === 'whole'))).toBeCloseTo(12 - low);
	});

	it('has none where two rooms are open to each other, nor on a rail', () => {
		const open = build([room('Kök', 1, 1, 4, 4), room('Vardagsrum', 4, 1, 8, 4)]);
		expect(length(wallFaces(open).filter((face) => face.room === 0))).toBeCloseTo(9);
		expect(wallFaces(build([room('Balkong', 1, 1, 4, 4)]))).toEqual([]);
	});
});

describe('wallFaces in the space between rooms', () => {
	it('belongs to the room that got the space', () => {
		const home = build([room('Kök', 1, 1, 4, 4), room('Vardagsrum', 4.8, 1, 9, 4)]);
		const [extra] = home.extras;
		expect(extra.room).toBe(1);
		// The far wall of the space, and its short sides.
		const own = wallFaces(home).filter((f) => f.room === 1);
		expect(own.some((f) => f.across === 'x' && f.into === 1 && f.at === extra.x1)).toBe(true);
		expect(own.some((f) => f.across === 'z' && f.from === extra.x1)).toBe(true);
	});
});

describe('kitchenUnits', () => {
	const home = build([room('Kök', 1, 1, 4, 4), room('Balkong', 5, 1, 8, 4)]);
	const unit = (x1: number, y1: number, x2: number, y2: number) =>
		kitchenUnits([{ x1: x1 / 10, y1: y1 / 10, x2: x2 / 10, y2: y2 / 10 }], home, 1000, 1);

	it('keeps a worktop inside its room', () => {
		const [found] = unit(0.9, 0.8, 3, 1.6);
		expect(found).toMatchObject({ room: 0, x1: 1, z1: 1 });
		expect(found.z2).toBeCloseTo(1.6);
	});
	it.each([
		['too deep', [1, 1, 3, 3]],
		['too thin', [1, 1, 3, 1.2]],
		['in no room', [4.2, 1, 4.8, 3]],
		['outdoors', [5, 1, 5.6, 3]]
	] as const)('leaves out one that is %s', (_, [x1, y1, x2, y2]) => {
		expect(unit(x1, y1, x2, y2)).toEqual([]);
	});
});

describe('wardrobes', () => {
	const home = (rooms: Room[], closets: Room[], doors: { x: number; y: number }[] = []) =>
		homeModel(
			rooms,
			doors.map(({ x, y }) => ({ x: x / 10, y: y / 10 })),
			1000,
			1,
			closets
		)!;
	const hall = room('Hall', 1, 1, 3, 6);
	const bedroom = room('Sovrum', 3.8, 1, 8, 6);

	it('stand between two rooms, open to their own and walled off from the other', () => {
		const { wardrobes, extras, walls, ways } = home(
			[hall, bedroom],
			[room('Sovrum', 3.15, 1, 3.75, 4)]
		);
		expect(wardrobes).toHaveLength(1);
		expect(wardrobes[0]).toMatchObject({ room: 1, front: 'x2' });
		expect(wardrobes[0].x2).toBeCloseTo(3.8);
		expect(at(walls, 3.1, 2)).toBe(true);
		expect(at(walls, 3.78, 2)).toBe(false);
		expect(at(extras, 3.5, 2)).toBe(true);
		expect(ways).toEqual([]);
	});

	it('leave the way beside them to the door', () => {
		const { ways, walls } = home(
			[hall, bedroom],
			[room('Sovrum', 3.15, 1, 3.75, 4)],
			[{ x: 3.1, y: 5 }]
		);
		expect(ways.map(({ rooms }) => rooms)).toEqual([[0, 1]]);
		expect(at(walls, 3.4, 5)).toBe(false);
	});

	it('are never what a door leads to', () => {
		const closet = [room('Sovrum', 3.15, 1, 3.75, 4)];
		const { doors } = home([hall, bedroom], closet, [{ x: 3.1, y: 3.7 }]);
		expect(at(doors, 3.05, 3.7)).toBe(false);
	});

	it('fill a space two deep, each facing its own room', () => {
		const { wardrobes, extras } = home(
			[hall, room('Sovrum', 4.4, 1, 8, 6)],
			[room('Hall', 3, 1, 3.65, 6), room('Sovrum', 3.7, 1, 4.4, 6)]
		);
		expect(wardrobes.map(({ room, front }) => [room, front])).toEqual([
			[0, 'x1'],
			[1, 'x2']
		]);
		for (const x of [3.3, 4]) expect(at(extras, x, 3)).toBe(true);
	});

	it('face the room they stand in, whatever its name is now', () => {
		const { wardrobes, extras, floors } = home([bedroom], [room('Hall', 3.8, 1, 4.4, 4)]);
		expect(wardrobes[0]).toMatchObject({ room: 0, front: 'x2' });
		expect(extras).toEqual([]);
		expect(clearOf(floors[0], wardrobes).x1).toBeCloseTo(4.4);
	});

	it('are left out when they are beside no room', () => {
		expect(home([hall], [room('Hall', 8, 8, 9, 9)]).wardrobes).toEqual([]);
	});

	it('have doors half a metre wide', () => {
		expect(leavesOf({ x1: 0, x2: 0.6, z1: 0, z2: 2, room: 0, front: 'x2' })).toHaveLength(3);
	});
});
