import { describe, expect, it } from 'vitest';
import { closesAt, dragAxis, held, restAt } from './drag.ts';

describe('dragAxis', () => {
	it('waits until the movement is long enough to tell', () => {
		expect(dragAxis(1, 2)).toBeNull();
	});
	it('is a drag only when it is mostly up or down', () => {
		expect(dragAxis(3, -12)).toBe('drag');
		expect(dragAxis(12, 3)).toBe('other');
	});
});

describe('held', () => {
	it('follows the finger between the stops', () => {
		expect(held(300, [0, 150, 600])).toBe(300);
	});
	it('gives a little past them', () => {
		expect(held(700, [0, 150, 600])).toBeGreaterThan(600);
		expect(held(5000, [0, 150, 600])).toBeLessThanOrEqual(616);
		// A sheet that can't be put away.
		expect(held(-400, [150, 600])).toBeGreaterThanOrEqual(134);
	});
});

describe('restAt', () => {
	const stops = [0, 150, 600];

	it('goes to the nearest stop when let go slowly', () => {
		expect(restAt(400, 0.1, 150, stops)).toBe(600);
		expect(restAt(300, 0.1, 150, stops)).toBe(150);
		expect(restAt(60, -0.1, 150, stops)).toBe(0);
	});
	it('is put away after a third of it, or 120 pixels of a high one', () => {
		expect(closesAt(150)).toBe(100);
		expect(restAt(101, -0.1, 150, stops)).toBe(150);
		expect(restAt(99, -0.1, 150, stops)).toBe(0);
		expect(restAt(325, -0.1, 440, [0, 440, 780])).toBe(440);
		expect(restAt(319, -0.1, 440, [0, 440, 780])).toBe(0);
	});
	it('goes on to the next stop when flicked, one at a time', () => {
		expect(restAt(200, 1, 150, stops)).toBe(600);
		expect(restAt(560, -1, 600, stops)).toBe(150);
		expect(restAt(120, -1, 150, stops)).toBe(0);
	});
	it('folds a tall sheet however far it is pulled', () => {
		expect(restAt(140, -1, 600, [150, 600])).toBe(150);
		expect(restAt(140, -0.1, 600, [150, 600])).toBe(150);
	});
	it('returns when flicked back the way it came', () => {
		expect(restAt(100, 1, 150, stops)).toBe(150);
		expect(restAt(300, -1, 150, stops)).toBe(150);
	});
	it('takes a slipped tap for no flick', () => {
		expect(restAt(140, -1, 150, stops)).toBe(150);
	});
	it('stays when there is nowhere further to go', () => {
		expect(restAt(610, 1, 580, stops)).toBe(600);
		expect(restAt(136, -1, 165, [150, 600])).toBe(150);
	});
});
