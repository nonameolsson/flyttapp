import { describe, expect, it } from 'vitest';
import { heldInside, isDoubleTap, MAX_SCALE, WHOLE, zoomAt } from './photo-zoom.ts';

describe('zoomAt', () => {
	it('keeps the point under the finger where it is', () => {
		const zoom = zoomAt(WHOLE, 2, { x: 50, y: -20 });
		// The photo's own point 50, -20 lies at shift + scale * point.
		expect(zoom.x + 2 * 50).toBe(50);
		expect(zoom.y + 2 * -20).toBe(-20);
	});

	it('comes back to the whole photo', () => {
		const there = zoomAt(WHOLE, 2.5, { x: 40, y: 40 });
		const back = zoomAt(there, 1, { x: 40, y: 40 });
		expect(back.scale).toBe(1);
		expect(back.x).toBeCloseTo(0);
		expect(back.y).toBeCloseTo(0);
	});

	it('stops at the smallest and the largest size', () => {
		expect(zoomAt(WHOLE, 0.3, WHOLE).scale).toBe(1);
		expect(zoomAt(WHOLE, 40, WHOLE).scale).toBe(MAX_SCALE);
	});
});

describe('heldInside', () => {
	const room = { width: 400, height: 800 };
	const photo = { width: 400, height: 300 };

	it('stops at the edges of the photo', () => {
		expect(heldInside({ scale: 2, x: 900, y: 0 }, photo, room).x).toBe(200);
		expect(heldInside({ scale: 2, x: -900, y: 0 }, photo, room).x).toBe(-200);
	});

	it('stays in the middle where there is room to spare', () => {
		expect(heldInside({ scale: 2, x: 0, y: 90 }, photo, room).y).toBe(0);
	});
});

describe('isDoubleTap', () => {
	const first = { x: 10, y: 10, at: 1000 };

	it('takes two quick taps on the same spot', () => {
		expect(isDoubleTap(first, { x: 14, y: 8, at: 1200 })).toBe(true);
	});

	it('leaves slow, distant and single taps alone', () => {
		expect(isDoubleTap(first, { x: 10, y: 10, at: 1500 })).toBe(false);
		expect(isDoubleTap(first, { x: 90, y: 10, at: 1100 })).toBe(false);
		expect(isDoubleTap(null, first)).toBe(false);
	});
});
