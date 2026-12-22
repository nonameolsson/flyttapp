import { describe, expect, it } from 'vitest';
import { keptOpen } from './kept-open.ts';

describe('keptOpen', () => {
	it('leaves a section alone until its condition holds', () => {
		const open = keptOpen();
		expect(open('a', false)).toBeUndefined();
		expect(open('a', true)).toBe(true);
	});

	it('stays true when the condition stops holding', () => {
		const open = keptOpen();
		open('a', true);
		expect(open('a', false)).toBe(true);
	});

	it('keeps each section apart', () => {
		const open = keptOpen();
		open('a', true);
		expect(open('b', false)).toBeUndefined();
	});
});
