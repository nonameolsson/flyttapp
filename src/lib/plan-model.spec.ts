import { describe, expect, it } from 'vitest';
import type { Room } from '#lib/furniture.ts';
import { distanceTo, eyeIn, homeModel, partsOf, type Flat } from './plan-model.ts';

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

	it('never reaches outside the size the household gave', () => {
		for (const name of ['Soffa', 'Säng', 'Stol', 'Matbord', 'Byrå', 'Lampa']) {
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

	it('steps back further on a narrow screen', () => {
		expect(distanceTo(flat, 40, 0.6)).toBeGreaterThan(distanceTo(flat, 40, 1.6));
	});
});
