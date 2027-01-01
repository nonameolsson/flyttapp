import { describe, expect, it } from 'vitest';
import type { Point, Room } from '#lib/furniture.ts';
import { homeModel, type Line } from './plan-model.ts';
import {
	awayOf,
	cutAt,
	frameOf,
	handleOf,
	isFarSide,
	leafOf,
	sillBoard,
	splitWalls
} from './plan-windows.ts';

// A drawing 10 m wide and 10 m high: two rooms beside each other, and a balcony above the left one.
const tenth = <T extends object>(value: T) =>
	Object.fromEntries(
		Object.entries(value).map(([key, one]) => [key, typeof one === 'number' ? one / 10 : one])
	) as T;
const ROOMS: Room[] = [
	{ name: 'Vardagsrum', x1: 1, y1: 3, x2: 5, y2: 8 },
	{ name: 'Kök', x1: 5.1, y1: 3, x2: 9, y2: 8 },
	{ name: 'Balkong', x1: 1, y1: 1.4, x2: 5, y2: 2.85 }
];
const build = (windows: Line[] = [], rooms = ROOMS, doors: Point[] = []) =>
	homeModel(rooms.map(tenth), doors.map(tenth), 1000, 1, [], windows.map(tenth))!;
const split = (home = build()) => splitWalls(home, 2.4);
const area = ({ x1, x2, z1, z2 }: { x1: number; x2: number; z1: number; z2: number }) =>
	(x2 - x1) * (z2 - z1);

describe('which walls can stand whole', () => {
	it('are the outer ones, each by the way it looks out', () => {
		const ways = split().outer.map(({ away: { x, z } }) => `${x},${z}`);
		expect(new Set(ways)).toEqual(new Set(['0,-1', '1,0', '-1,0', '0,1', '1,-1', '1,1', '-1,1']));
	});

	it('are not those between rooms or towards a balcony', () => {
		const { inner, outer } = split();
		const covers = (walls: typeof inner.walls, x: number, z: number) =>
			walls.some((wall) => x > wall.x1 && x < wall.x2 && z > wall.z1 && z < wall.z2);
		expect(covers(inner.walls, 5.05, 5)).toBe(true);
		expect(covers(inner.walls, 3, 2.92)).toBe(true);
		for (const { walls } of outer) {
			expect(covers(walls, 5.05, 5)).toBe(false);
			expect(covers(walls, 3, 2.92)).toBe(false);
		}
		// The kitchen's has nothing behind it.
		expect(covers(outer.find(({ away }) => away.z === -1 && !away.x)!.walls, 7, 2.92)).toBe(true);
	});

	it('are never a wall with another part of the home close behind it', () => {
		const floors = [
			{ x1: 0, x2: 4, z1: 2, z2: 5 },
			{ x1: 0, x2: 4, z1: 0, z2: 1 }
		];
		const wall = { x1: 0, x2: 4, z1: 1.85, z2: 2 };
		expect(awayOf(wall, floors, [wall], 1.7)).toEqual({ x: 0, z: 0 });
		expect(awayOf(wall, floors, [wall], 0.5)).toEqual({ x: 0, z: -1 });
	});

	it('are not where walls inside the home meet', () => {
		// Two rooms above a third: the wall between them ends in the one below.
		const rooms = [
			{ name: 'Bad', x1: 1, y1: 1, x2: 4, y2: 4 },
			{ name: 'Hall', x1: 4.1, y1: 1, x2: 9, y2: 4 },
			{ name: 'Sovrum', x1: 1, y1: 4.1, x2: 9, y2: 8 }
		];
		const { outer } = split(build([], rooms, [{ x: 4.05, y: 2 }]));
		for (const { walls } of outer)
			for (const wall of walls)
				expect(wall.x1 < 4.05 && wall.x2 > 4.05 && wall.z1 > 1 && wall.z2 < 8).toBe(false);
	});

	it('leaves out nothing and has nothing twice', () => {
		const home = build([{ x1: 6, y1: 2.9, x2: 8, y2: 2.9 }]);
		const { inner, outer } = split(home);
		const sum = (walls: typeof home.walls) => walls.reduce((all, wall) => all + area(wall), 0);
		const after = [inner, ...outer].reduce((all, { walls }) => all + sum(walls), 0);
		expect(after).toBeCloseTo(sum(home.walls));
		expect(outer.flatMap(({ windows }) => windows)).toEqual(home.windows);
	});

	it('stand whole on the far side only', () => {
		const up = { x: 0, z: -1 } as const;
		expect(isFarSide(up, 0)).toBe(true);
		expect(isFarSide(up, Math.PI)).toBe(false);
		expect(isFarSide(up, Math.PI / 2)).toBe(false);
		// A corner goes with either of its walls.
		const corner = { x: 1, z: -1 } as const;
		expect([0, Math.PI / 2, Math.PI].map((heading) => isFarSide(corner, heading))).toEqual([
			true,
			true,
			false
		]);
	});
});

describe('a window', () => {
	const hole = { across: 'z', x1: 1, x2: 2.6, z1: 0, z2: 0.15 } as const;

	it('has a bar between its sashes and stays inside its hole', () => {
		const parts = frameOf(hole, 0.9, 2.1);
		expect(parts).toHaveLength(5);
		for (const { x1, x2, from, to } of parts) {
			expect(x1).toBeGreaterThanOrEqual(1);
			expect(x2).toBeLessThanOrEqual(2.6);
			expect(from).toBeGreaterThanOrEqual(0.9);
			expect(to).toBeLessThanOrEqual(2.1);
		}
		expect(frameOf({ ...hole, x2: 1.6 }, 0.9, 2.1)).toHaveLength(4);
	});

	it('has its sill in the room', () => {
		expect(sillBoard(hole, -1, 0.9).z2).toBeGreaterThan(0.15);
		expect(sillBoard(hole, 1, 0.9).z1).toBeLessThan(0);
	});

	it('is cut with its wall, and keeps its sides and its lower edge', () => {
		const parts = cutAt(frameOf(hole, 0.9, 2.1), 1.1);
		expect(parts).toHaveLength(4);
		expect(Math.max(...parts.map(({ to }) => to))).toBe(1.1);
	});
});

describe('a closed door', () => {
	const hole = { across: 'x', x1: 0, x2: 0.15, z1: 1, z2: 1.9 } as const;

	it('fills its opening, with a handle on both sides', () => {
		const leaf = leafOf(hole);
		expect(leaf).toMatchObject({ z1: 1, z2: 1.9 });
		expect(leaf.x1).toBeGreaterThan(0);
		expect(leaf.x2).toBeLessThan(0.15);
		const handle = handleOf(leaf);
		expect(handle.x1).toBeLessThan(leaf.x1);
		expect(handle.x2).toBeGreaterThan(leaf.x2);
		expect(handle.z1 > 1 && handle.z2 < 1.9).toBe(true);
	});
});
