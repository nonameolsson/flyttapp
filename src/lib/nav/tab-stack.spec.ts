import { describe, expect, it } from 'vitest';
import { isStart, stepsAbove } from './tab-stack.ts';

describe('stepsAbove', () => {
	const base = { index: 100, path: '/' };

	it('counts from the page the app was opened on', () => {
		expect(stepsAbove(base, 100, 1)).toBe(0);
		expect(stepsAbove(base, 102, 3)).toBe(2);
	});

	it('does not know when the page counts from another number', () => {
		expect(stepsAbove(base, 9_000, 3)).toBeNull();
		expect(stepsAbove(base, 99, 3)).toBeNull();
		expect(stepsAbove(base, null, 3)).toBeNull();
		expect(stepsAbove(null, 100, 3)).toBeNull();
	});
});

describe('isStart', () => {
	it("is the tab's own page, with the filters it was left with", () => {
		expect(isStart('/?sort=rent', '/')).toBe(true);
		expect(isStart('/ongoing', '/ongoing')).toBe(true);
	});

	it('is no other page, nor another view of it', () => {
		expect(isStart('/listings/a', '/')).toBe(false);
		expect(isStart('/?view=not-interested', '/')).toBe(false);
		expect(isStart('/ongoing?compare=a', '/ongoing')).toBe(false);
	});
});
