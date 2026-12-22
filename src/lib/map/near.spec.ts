import { describe, expect, it } from 'vitest';
import { followSpots, nearestFirst, roundedDistance, tooInexact, worthMoving } from './near.ts';

// Made-up positions.
const here = { lat: 55.55, lng: 14.35, accuracy: 10 };
/** About `meters` north of `here`. */
const north = (meters: number) => ({ lat: here.lat + meters / 111_195, lng: here.lng });
const home = (id: string, spot: { lat: number | null; lng: number | null }) => ({
	listing: { id, ...spot }
});

describe('nearestFirst', () => {
	it('puts the closest home first and says how far each is', () => {
		const items = [home('far', north(2000)), home('near', north(300))];
		const sorted = nearestFirst(items, here);
		expect(sorted.map(({ listing }) => listing.id)).toEqual(['near', 'far']);
		expect(sorted[0].km).toBeCloseTo(0.3, 2);
	});

	it('leaves out homes without a position', () => {
		expect(nearestFirst([home('unplaced', { lat: null, lng: null })], here)).toEqual([]);
	});

	it('keeps the order of homes equally far away', () => {
		const items = [home('best', north(100)), home('second', north(100))];
		expect(nearestFirst(items, here).map(({ listing }) => listing.id)).toEqual(['best', 'second']);
	});
});

describe('roundedDistance', () => {
	it('says whole tens of metres under a kilometre', () => {
		expect(roundedDistance(0.347)).toEqual({ unit: 'm', value: 350 });
		expect(roundedDistance(0)).toEqual({ unit: 'm', value: 10 });
	});

	it('says kilometres from there on, with one decimal under ten', () => {
		expect(roundedDistance(0.997)).toEqual({ unit: 'km', value: 1 });
		expect(roundedDistance(4.23)).toEqual({ unit: 'km', value: 4.2 });
		expect(roundedDistance(63.4)).toEqual({ unit: 'km', value: 63 });
	});
});

describe('worthMoving', () => {
	it('takes the first fix and a real step', () => {
		expect(worthMoving(null, here)).toBe(true);
		expect(worthMoving(here, { ...here, ...north(30) })).toBe(true);
	});

	it('ignores GPS noise', () => {
		expect(worthMoving(here, { ...here, ...north(5), accuracy: 12 })).toBe(false);
	});

	it('takes a fix that became good enough to measure from', () => {
		expect(worthMoving({ ...here, accuracy: 510 }, { ...here, accuracy: 495 })).toBe(true);
	});
});

describe('followSpots', () => {
	it('keeps the member in view when a home is close', () => {
		expect(followSpots(here, { ...north(400), km: 0.4 })).toEqual([[here.lng, here.lat]]);
	});

	it('adds the nearest home when none is close', () => {
		const nearest = { ...north(4000), km: 4 };
		expect(followSpots(here, nearest)).toEqual([
			[here.lng, here.lat],
			[nearest.lng, nearest.lat]
		]);
	});

	it('shows the whole circle of an inexact position', () => {
		const inexact = { ...here, accuracy: 2000 };
		expect(tooInexact(inexact)).toBe(true);
		const spots = followSpots(inexact, { ...north(400), km: 0.4 });
		expect(Math.max(...spots.map(([, lat]) => lat))).toBeCloseTo(north(2000).lat, 3);
	});
});
