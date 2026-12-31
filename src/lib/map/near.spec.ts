import { describe, expect, it } from 'vitest';
import {
	distanceFrom,
	followSpots,
	isFar,
	nearestFirst,
	roundedDistance,
	tooInexact,
	walkMinutes,
	worthMoving
} from './near.ts';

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

describe('isFar', () => {
	it('starts at one kilometre', () => {
		expect(isFar(null, 1.05)).toBe(true);
		expect(isFar(null, 0.95)).toBe(false);
	});

	it('takes more than a step over the line to change its mind', () => {
		expect(isFar(false, 1.05)).toBe(false);
		expect(isFar(false, 1.15)).toBe(true);
		expect(isFar(true, 0.95)).toBe(true);
		expect(isFar(true, 0.85)).toBe(false);
	});
});

describe('distanceFrom', () => {
	it('says the distance as it is from a good position', () => {
		expect(distanceFrom(0.24, 10)).toEqual({ close: false, about: false, unit: 'm', value: 240 });
	});

	it('rounds to what a rough position can tell, and says "about"', () => {
		expect(distanceFrom(0.24, 80)).toEqual({ close: false, about: true, unit: 'm', value: 250 });
		expect(distanceFrom(1.23, 450)).toEqual({ close: false, about: true, unit: 'km', value: 1 });
	});

	it('says "close by" within the error', () => {
		expect(distanceFrom(0.02, 450)).toEqual({ close: true });
	});
});

describe('walkMinutes', () => {
	it('counts the detour of streets', () => {
		expect(walkMinutes(0.24)).toBe(4);
		expect(walkMinutes(0.01)).toBe(1);
	});
});

describe('followSpots', () => {
	const me = [here.lng, here.lat];
	const at = (meters: number) => ({ ...north(meters), km: meters / 1000 });
	const spot = ({ lat, lng }: { lat: number; lng: number }) => [lng, lat];

	it('keeps the member and up to three close homes in view', () => {
		const homes = [at(100), at(300), at(600), at(900), at(1500)];
		expect(followSpots(here, homes)).toEqual([me, ...homes.slice(0, 3).map(spot)]);
	});

	it('adds the nearest home when none is close', () => {
		const homes = [at(4000), at(5000)];
		expect(followSpots(here, homes)).toEqual([me, spot(homes[0])]);
	});

	it('keeps the chosen home in view instead', () => {
		const chosen = north(3000);
		expect(followSpots(here, [at(100)], chosen)).toEqual([me, spot(chosen)]);
	});

	it('shows the whole circle of an inexact position', () => {
		const inexact = { ...here, accuracy: 2000 };
		expect(tooInexact(inexact)).toBe(true);
		const spots = followSpots(inexact, [at(400)]);
		expect(Math.max(...spots.map(([, lat]) => lat))).toBeCloseTo(north(2000).lat, 3);
	});
});
