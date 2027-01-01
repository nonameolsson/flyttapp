import { describe, expect, it } from 'vitest';
import type { Done, Ticks } from './moving-day.ts';
import { endToTick, groupKey, moveStage, nextToUnpack, usualBoxes } from './moving-stage.ts';

const day = '2027-03-10';
const counts = (count: number, out = 0, inside = 0, done = 0) => ({
	count,
	out,
	in: inside,
	done
});

describe('moveStage', () => {
	it('leaves the plan first until the evening before', () => {
		expect(moveStage(day, '2027-03-08', counts(45))).toBe(null);
		expect(moveStage(day, '2027-03-09', counts(45))).toBe('eve');
		expect(moveStage(day, day, counts(45))).toBe('day');
	});

	it('has the day also without boxes, and no unpacking after it', () => {
		for (const boxes of [null, counts(0)]) {
			expect(moveStage(day, '2027-03-09', boxes)).toBe('eve');
			expect(moveStage(day, day, boxes)).toBe('day');
			expect(moveStage(day, '2027-03-11', boxes)).toBe(null);
		}
	});

	it('follows a move that takes more than a day', () => {
		const span = { first: '2027-03-09', last: '2027-03-11' };
		expect(moveStage(day, '2027-03-08', counts(45), span)).toBe('eve');
		expect(moveStage(day, '2027-03-09', counts(45), span)).toBe('day');
		expect(moveStage(day, '2027-03-11', counts(45), span)).toBe('day');
		expect(moveStage(day, '2027-03-12', counts(45), span)).toBe('unpack');
	});

	it('says nothing without a date or a closed box', () => {
		expect(moveStage(null, day, counts(45))).toBe(null);
		expect(moveStage(day, day, counts(2, 2, 2, 2))).toBe(null);
	});

	it('is the day itself once a box has been carried out the evening before', () => {
		expect(moveStage(day, '2027-03-09', counts(45, 3))).toBe('day');
	});

	it('goes on to unpacking when all are in, or the day after', () => {
		expect(moveStage(day, day, counts(45, 45, 45))).toBe('unpack');
		expect(moveStage(day, '2027-03-11', counts(45, 45, 40))).toBe('day');
		expect(moveStage(day, '2027-03-11', counts(45, 45, 40, 1))).toBe('unpack');
		expect(moveStage(day, '2027-03-11', counts(45))).toBe('unpack');
		expect(moveStage(day, '2027-03-12', counts(45, 45, 40))).toBe('unpack');
	});

	it('lets the plan come first again after a month', () => {
		expect(moveStage(day, '2027-04-09', counts(45, 45, 45, 40))).toBe('unpack');
		expect(moveStage(day, '2027-04-10', counts(45, 45, 45, 40))).toBe(null);
	});
});

describe('endToTick', () => {
	it('is where this phone was, and the new home when nothing is left', () => {
		expect(endToTick(counts(45), null)).toBe('out');
		expect(endToTick(counts(45, 3), 'in')).toBe('in');
		expect(endToTick(counts(45, 45), 'out')).toBe('in');
	});
});

describe('usualBoxes', () => {
	it('goes by the size of the home', () => {
		expect(usualBoxes(70)).toEqual({ from: 55, to: 75 });
		expect(usualBoxes(80)).toEqual({ from: 55, to: 75 });
		expect(usualBoxes(150)).toEqual({ from: 95, to: 130 });
	});
	it('does not guess', () => {
		expect(usualBoxes(null)).toBe(null);
		expect(usualBoxes(undefined)).toBe(null);
		expect(usualBoxes(18)).toBe(null);
	});
});

describe('nextToUnpack', () => {
	const at = '2027-03-10T12:00:00.000Z';
	const box = (
		number: number,
		room: string | null,
		{ first = false, done = false, here = true } = {}
	) => ({
		id: `b${number}`,
		number,
		room,
		first,
		done: done ? ({ as: 'unpacked', at, by: null, waiting: false } satisfies Done) : null,
		ticks: { out: null, in: here ? { at, by: null, waiting: false } : null } satisfies Ticks
	});
	const next = (
		boxes: ReturnType<typeof box>[],
		chosen: string | null = null,
		skipped: string[] = [],
		current: string | null = null
	) => nextToUnpack(boxes, chosen, new Set(skipped), current)?.box.number;

	it('begins with those to open first, then the room that is begun', () => {
		expect(next([box(1, 'Sovrum'), box(2, 'Kök', { first: true })])).toBe(2);
		expect(next([box(1, 'Sovrum'), box(2, 'Kök', { done: true }), box(3, 'Kök')])).toBe(3);
		expect(next([box(1, 'Kök'), box(2, 'Sovrum')])).toBe(2);
	});

	it('keeps to the chosen room, and goes on when it is empty', () => {
		const chosen = groupKey({ first: false, room: 'Kök' });
		expect(next([box(1, 'Sovrum'), box(2, 'Kök')], chosen)).toBe(2);
		expect(next([box(1, 'Sovrum'), box(2, 'Kök', { done: true })], chosen)).toBe(1);
	});

	it('comes back to a skipped box when nothing else is left', () => {
		const boxes = [box(1, 'Kök'), box(2, 'Kök')];
		expect(next(boxes, null, ['b1'])).toBe(2);
		expect(next([boxes[0], box(2, 'Kök', { done: true })], null, ['b1'])).toBe(1);
	});

	it('leaves one that has not come to the last', () => {
		expect(next([box(1, 'Kök', { here: false }), box(2, 'Kök')])).toBe(2);
		expect(next([box(1, 'Kök', { here: false })])).toBe(1);
	});

	it('keeps the box that shows', () => {
		const boxes = [box(1, 'Kök'), box(2, 'Kök')];
		expect(next(boxes, null, [], 'b2')).toBe(2);
		expect(next(boxes, null, ['b2'], 'b2')).toBe(1);
	});

	it('is null when all are done', () => {
		expect(nextToUnpack([box(1, 'Kök', { done: true })], null, new Set())).toBe(null);
	});
});
