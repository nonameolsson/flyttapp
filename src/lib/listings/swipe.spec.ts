import { describe, expect, it } from 'vitest';
import { startsSwipe, swipeAxis, swipeDistance } from './swipe.ts';

describe('startsSwipe', () => {
	it('leaves the sides of the screen to the phone', () => {
		expect(startsSwipe(10, 390)).toBe(false);
		expect(startsSwipe(380, 390)).toBe(false);
		expect(startsSwipe(24, 390)).toBe(true);
		expect(startsSwipe(200, 390)).toBe(true);
	});
});

describe('swipeAxis', () => {
	it('waits until the movement is long enough to tell', () => {
		expect(swipeAxis(6, 2)).toBeNull();
	});
	it('takes a clearly sideways movement, either way', () => {
		expect(swipeAxis(14, 3)).toBe('swipe');
		expect(swipeAxis(-14, -6)).toBe('swipe');
	});
	it('leaves scrolling, pulling and diagonals alone', () => {
		expect(swipeAxis(2, 14)).toBe('other');
		expect(swipeAxis(12, 12)).toBe('other');
		expect(swipeAxis(12, -9)).toBe('other');
	});
});

describe('swipeDistance', () => {
	it('is a third of the tag, within bounds', () => {
		expect(swipeDistance(366)).toBe(122);
		expect(swipeDistance(180)).toBe(72);
		expect(swipeDistance(700)).toBe(128);
	});
});
