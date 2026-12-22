import { describe, expect, it } from 'vitest';
import { countNew, direction, RELEASE_PX, tagOffset } from './pull.ts';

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

describe('countNew', () => {
	it('counts homes that were not in the list, not those that left it', () => {
		const homes = (...ids: string[]) => ids.map((id) => ({ id }));
		expect(countNew(homes('a', 'b'), homes('c', 'a', 'd'))).toBe(2);
		expect(countNew(homes('a', 'b'), homes('a'))).toBe(0);
	});
});
