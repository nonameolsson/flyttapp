import { describe, expect, it } from 'vitest';
import { markStart } from './tab-mark.ts';

describe('markStart', () => {
	it('starts at the old tab, as wide as its mark was', () => {
		expect(markStart({ x: 50, y: 20, width: 40 }, { x: 150, y: 20, width: 80 })).toBe(
			'translate(-100px, 0px) scaleX(0.5)'
		);
	});

	it('travels down a column', () => {
		expect(markStart({ x: 96, y: 20, width: 190 }, { x: 96, y: 116, width: 190 })).toBe(
			'translate(0px, -96px) scaleX(1)'
		);
	});

	it('does nothing between marks in the same place, or without one', () => {
		expect(markStart({ x: 50, y: 20, width: 40 }, { x: 50, y: 20, width: 40 })).toBeNull();
		expect(markStart({ x: 50, y: 20, width: 0 }, { x: 150, y: 20, width: 40 })).toBeNull();
	});
});
