import { describe, expect, it } from 'vitest';
import type { Room } from './furniture.ts';
import { doorsToMeasure } from './plan-doors.ts';

// 10 m wide and as high: a hall with a living room to the right of it.
const hall: Room = { name: 'Hall', x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };
const living: Room = { name: 'Vardagsrum', x1: 0.41, y1: 0.1, x2: 0.8, y2: 0.4 };
const between = { x: 0.405, y: 0.2 };
const out = { x: 0.1, y: 0.25 };
const back = { x: 0.8, y: 0.25 };
const nowhere = { x: 0.95, y: 0.95 };

const names = (front: typeof out | null, drawingCm: number | null = 1000) =>
	doorsToMeasure([hall, living], [between, back, nowhere, out], front, drawingCm, 1, []);

describe('doorsToMeasure', () => {
	it('starts with the front door, and leaves out one in no wall', () => {
		const doors = names(null);
		expect(doors.map(({ at }) => at)).toEqual([out, between, back]);
		expect(doors[1].name).toContain('Hall');
		expect(doors[1].name).toContain('Vardagsrum');
	});

	it('follows the front door that a member chose', () => {
		expect(names(back)[0].at).toEqual(back);
	});

	it('finds them before the scale is known', () => {
		expect(names(null, null)).toHaveLength(3);
	});
});
