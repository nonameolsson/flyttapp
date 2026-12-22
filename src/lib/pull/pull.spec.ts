import { describe, expect, it } from 'vitest';
import { arrivals, direction, RELEASE_PX, tagOffset } from './pull.ts';

describe('direction', () => {
	it('waits until the finger has moved a little', () => {
		expect(direction(0, 6)).toBe('unsettled');
		expect(direction(-7, 2)).toBe('unsettled');
	});

	it('is a pull only when mostly downward', () => {
		expect(direction(3, 12)).toBe('pull');
		expect(direction(12, 3)).toBe('other');
		expect(direction(-9, 9)).toBe('other');
		expect(direction(0, -12)).toBe('other');
	});
});

describe('tagOffset', () => {
	it('follows the finger with growing resistance, never past its reach', () => {
		expect(tagOffset(-20)).toBe(0);
		expect(tagOffset(40)).toBeLessThan(40);
		expect(tagOffset(100)).toBeLessThan(RELEASE_PX);
		expect(tagOffset(170)).toBeGreaterThan(RELEASE_PX);
		expect(tagOffset(5000)).toBeLessThanOrEqual(110);
	});
});

describe('arrivals', () => {
	it('names the new homes that were not in the list', () => {
		const before = [{ id: 'a' }, { id: 'b' }];
		expect(arrivals(before, ['c', 'a', 'd'])).toEqual(['c', 'd']);
		expect(arrivals(before, ['a'])).toEqual([]);
	});
});
