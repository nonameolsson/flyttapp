import { describe, expect, it } from 'vitest';
import type { Room } from '#lib/furniture.ts';
import {
	distanceTo,
	eyeIn,
	fovInside,
	hasBack,
	hides,
	homeModel,
	kitchenUnits,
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

	it('steps back further on a narrow screen, and no further than a wide home needs', () => {
		const far = (heading: number, aspect: number) => distanceTo(flat, heading, 1.1, 40, aspect);
		expect(far(0, 0.6)).toBeGreaterThan(far(0, 1.6));
		// Turned so that its long side lies along the picture.
		expect(far(Math.PI / 2, 3)).toBeLessThan(far(0, 3));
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
});

describe('wallFaces', () => {
	const home = build([room('Kök', 1, 1, 4, 4), room('Sovrum', 4.4, 1, 8, 4)], [{ x: 4.2, y: 2 }]);
	const length = (faces: ReturnType<typeof wallFaces>) =>
		faces.reduce((sum, { from, to }) => sum + to - from, 0);

	it('gives each room its own side of every wall, with the door left open', () => {
		const faces = wallFaces(home);
		const kitchen = faces.filter((face) => face.room === 0);
		expect(length(kitchen.filter(({ above }) => !above))).toBeCloseTo(12 - 0.8);
		expect(length(kitchen.filter(({ above }) => above))).toBeCloseTo(0.8);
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

	it('has none where two rooms are open to each other, nor on a rail', () => {
		const open = build([room('Kök', 1, 1, 4, 4), room('Vardagsrum', 4, 1, 8, 4)]);
		expect(length(wallFaces(open).filter((face) => face.room === 0))).toBeCloseTo(9);
		expect(wallFaces(build([room('Balkong', 1, 1, 4, 4)]))).toEqual([]);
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
