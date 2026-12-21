import { describe, expect, it } from 'vitest';
import { closesOnRelease, isVerticalDrag, wasTap } from './viewer.ts';

describe('isVerticalDrag', () => {
	it('is not a drag inside the tap slop', () => {
		expect(isVerticalDrag(0, 8)).toBe(false);
	});

	it('is vertical when it moved more down than across', () => {
		expect(isVerticalDrag(5, 30)).toBe(true);
		expect(isVerticalDrag(-5, -30)).toBe(true);
	});

	it('leaves a sideways swipe to the scroll snap', () => {
		expect(isVerticalDrag(60, 20)).toBe(false);
	});
});

describe('closesOnRelease', () => {
	it('closes past a sixth of the screen', () => {
		expect(closesOnRelease(150, 844)).toBe(true);
		expect(closesOnRelease(130, 844)).toBe(false);
	});

	it('needs at least 80px on a short screen', () => {
		expect(closesOnRelease(70, 390)).toBe(false);
		expect(closesOnRelease(81, 390)).toBe(true);
	});

	it('never closes on a drag up', () => {
		expect(closesOnRelease(-200, 844)).toBe(false);
	});
});

describe('wasTap', () => {
	it('is a tap when one finger barely moved', () => {
		expect(wasTap(3, 4, 1)).toBe(true);
	});

	it('is not a tap after a drag or with two fingers', () => {
		expect(wasTap(0, 40, 1)).toBe(false);
		expect(wasTap(0, 0, 2)).toBe(false);
	});
});
