import { describe, expect, it } from 'vitest';
import type { WallFace } from './plan-model.ts';
import { shadesOf, skirtingOf } from './plan-shades.ts';

const WHOLE_M = 2.4;
// A room 4 m wide and 3 m deep, with its west, north and east walls; the south side is open.
const face = (one: Partial<WallFace>): WallFace => ({
	room: 0,
	across: 'x',
	at: 0,
	from: 0,
	to: 3,
	into: 1,
	part: 'whole',
	...one
});
const WEST = face({});
const EAST = face({ at: 4, into: -1 });
const NORTH = face({ across: 'z', at: 0, from: 0, to: 4 });
const on = (faces: WallFace[], whole: number | null = WHOLE_M) =>
	shadesOf(faces, whole).map((shade) => shade.on);

describe('where the home is darker', () => {
	it('is only on the floor from above, where the walls are cut', () => {
		expect(on([WEST, NORTH], null)).toEqual(['floor', 'floor']);
	});

	it('is at the floor and the ceiling inside a room', () => {
		expect(on([WEST])).toEqual(['floor', 'low', 'high']);
	});

	it('is in the corners where two walls of a room meet, and not at an open end', () => {
		const shades = shadesOf([WEST, NORTH, EAST], WHOLE_M);
		const corners = (one: WallFace) =>
			shades.filter(({ face, on }) => face === one && (on === 'start' || on === 'end'));
		expect(corners(NORTH).map(({ on }) => on)).toEqual(['start', 'end']);
		expect(corners(WEST).map(({ on }) => on)).toEqual(['start']);
		expect(corners(EAST).map(({ on }) => on)).toEqual(['start']);
	});

	it('is not in a corner with a wall of another room', () => {
		expect(on([WEST, face({ ...NORTH, room: 1 })])).not.toContain('start');
	});

	it('leaves out the floor in a doorway, and the ceiling under a window', () => {
		expect(on([face({ part: 'door' })])).toEqual(['high']);
		expect(on([face({ part: 'sill' })])).toEqual(['floor', 'low']);
		expect(on([face({ part: 'head' })])).toEqual(['high']);
	});

	it('keeps a corner within a wall that is narrower than it', () => {
		const narrow = face({ to: 0.1 });
		const corner = shadesOf([narrow, NORTH], WHOLE_M).find(
			({ face, on }) => face === narrow && on === 'start'
		);
		expect(corner).toMatchObject({ from: 0, to: 0.1 });
	});
});

describe('a skirting board', () => {
	it('stands along the wall, on the side of its room', () => {
		expect(skirtingOf(WEST)).toMatchObject({ x1: 0, z1: 0, z2: 3 });
		expect(skirtingOf(WEST)!.x2).toBeGreaterThan(0);
		expect(skirtingOf(EAST)!.x1).toBeLessThan(4);
		expect(skirtingOf(EAST)!.x2).toBe(4);
	});

	it('goes on under a window and stops at a door', () => {
		expect(skirtingOf(face({ part: 'sill' }))).not.toBeNull();
		expect(skirtingOf(face({ part: 'door' }))).toBeNull();
		expect(skirtingOf(face({ part: 'head' }))).toBeNull();
	});
});
