import { describe, expect, it } from 'vitest';
import { give, isFlick, startsSwipe, swipeAxis, swipeDistance } from './swipe.ts';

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

describe('give', () => {
	it('follows the finger a little and never past the page margin', () => {
		expect(give(0)).toBeCloseTo(0);
		expect(give(20)).toBeGreaterThan(2);
		expect(give(300)).toBeLessThanOrEqual(10);
		expect(give(-300)).toBeGreaterThanOrEqual(-10);
	});
});

describe('isFlick', () => {
	it('takes a quick movement onwards once the label is out', () => {
		expect(isFlick(70, 0.9)).toBe(true);
		expect(isFlick(-70, -0.9)).toBe(true);
	});
	it('leaves a slow, a short and a returning one alone', () => {
		expect(isFlick(70, 0.2)).toBe(false);
		expect(isFlick(40, 1.5)).toBe(false);
		expect(isFlick(90, -0.9)).toBe(false);
	});
});
