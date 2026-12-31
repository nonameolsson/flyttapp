import { describe, expect, it } from 'vitest';
import {
	bearing,
	compassHolds,
	declination,
	eased,
	focalLength,
	headingOf,
	homesAround,
	inRows,
	lookFrom,
	looksDown,
	MOST_HOMES,
	northOffset,
	project,
	turn
} from './look.ts';

const here = { lat: 55.556, lng: 14.349, accuracy: 10 };
const home = (id: string, lat: number | null, lng: number | null) => ({
	listing: { id, lat, lng }
});
/** Metres north and east of the member. */
const at = (id: string, north: number, east: number) =>
	home(id, here.lat + north / 111_195, here.lng + east / 62_900);

describe('directions', () => {
	it('turns the short way round', () => {
		expect(turn(350)).toBe(-10);
		expect(turn(-190)).toBe(170);
		expect(turn(725)).toBe(5);
	});

	it('knows the way to a spot', () => {
		expect(bearing(here, at('n', 500, 0).listing as never)).toBeCloseTo(0, 1);
		expect(bearing(here, at('e', 0, 500).listing as never)).toBeCloseTo(90, 1);
		expect(bearing(here, at('sw', -500, -500).listing as never)).toBeCloseTo(225, 0);
	});

	// World Magnetic Model 2025, for mid 2027.
	it.each([
		['Malmö', 55.6, 13, 5.51],
		['Göteborg', 57.7, 11.97, 5.41],
		['Stockholm', 59.33, 18.07, 7.88],
		['Umeå', 63.8, 20.3, 10.04],
		['Kiruna', 67.86, 20.2, 11.44]
	])('knows how far off a compass is in %s', (_, lat, lng, degrees) => {
		expect(Math.abs(declination({ lat, lng }) - degrees)).toBeLessThan(0.8);
	});
});

describe('how the phone is held', () => {
	it('points where the phone does, upright, tilted and lying down', () => {
		// Alpha counts the other way round from a compass: 270 is east.
		for (const beta of [5, 40, 80, 90, 100, 130]) {
			expect(headingOf(lookFrom(270, beta, 0))).toBeCloseTo(90, 5);
		}
		expect(looksDown(lookFrom(270, 20, 0))).toBe(true);
		expect(looksDown(lookFrom(270, 80, 0))).toBe(false);
	});

	it('puts a home ahead in the middle, one to the right to the right, and none behind', () => {
		const look = lookFrom(0, 90, 0);
		const ahead = project(look, 0, 600)!;
		expect(ahead.x).toBeCloseTo(0);
		expect(ahead.y).toBeCloseTo(0);
		expect(project(look, 10, 600)!.x).toBeCloseTo(600 * Math.tan(Math.PI / 18));
		expect(project(look, -10, 600)!.x).toBeLessThan(0);
		expect(project(look, 180, 600)).toBeNull();
	});

	it('moves the horizon down as the camera is raised', () => {
		expect(project(lookFrom(0, 100, 0), 0, 600)!.y).toBeGreaterThan(0);
		expect(project(lookFrom(0, 80, 0), 0, 600)!.y).toBeLessThan(0);
	});

	it('works with the phone on its side, turned either way', () => {
		// The camera to the north: the phone's top then points west (alpha 90)
		// when it is turned anticlockwise, and east when it is turned clockwise.
		for (const [gamma, alpha, angle] of [
			[-90, 90, 90],
			[90, 270, 270]
		]) {
			const look = lookFrom(alpha, 0, gamma, angle);
			expect(headingOf(look)).toBeCloseTo(0, 5);
			expect(look.up[2]).toBeCloseTo(1);
			expect(project(look, 10, 600)!.x).toBeGreaterThan(0);
		}
	});

	it('eases a tremble, and jumps when the phone was turned round', () => {
		const from = lookFrom(0, 90, 0);
		const small = headingOf(eased(from, lookFrom(350, 90, 0), 0.5));
		expect(small).toBeCloseTo(5, 1);
		const round = lookFrom(180, 90, 0);
		expect(eased(from, round, 0.5)).toBe(round);
		expect(eased(null, from, 0.5)).toBe(from);
	});
});

describe("an iPhone's compass", () => {
	it('is believed while the phone is raised, not once it is upright', () => {
		expect(compassHolds(40, 5)).toBe(true);
		expect(compassHolds(88, 0)).toBe(false);
		expect(compassHolds(40, 70)).toBe(false);
	});

	it('ties angles that count from anywhere to north', () => {
		// The phone points east; its own count says 33.
		const alpha = 33 + northOffset(33, 90);
		expect(headingOf(lookFrom(alpha, 45, 0))).toBeCloseTo(90, 5);
		// Turned 20 degrees to the right and held upright, by its own count.
		expect(headingOf(lookFrom(alpha - 20, 92, 0))).toBeCloseTo(110, 5);
	});
});

describe('focalLength', () => {
	it('is that of the picture as it fills the screen', () => {
		// The picture is as tall as the screen, and its sides are cut.
		const upright = focalLength({ width: 390, height: 844 }, { width: 1080, height: 1920 });
		expect(upright).toBeCloseTo(422 / Math.tan((32.5 * Math.PI) / 180));
		// The same lens, whichever way the browser gives the picture's sides.
		const sideways = focalLength({ width: 844, height: 390 }, { width: 1920, height: 1080 });
		expect(sideways).toBeCloseTo(upright);
	});
});

describe('homesAround', () => {
	it('shows the homes within a kilometre, nearest first, with their directions', () => {
		const { shown, beside, far, more } = homesAround(
			[at('b', 0, 400), at('a', 200, 0), at('c', -3000, 0), home('none', null, null)],
			here
		);
		expect(shown.map(({ listing }) => listing.id)).toEqual(['a', 'b']);
		expect(shown[1].bearing).toBeCloseTo(90, 0);
		expect([beside.length, far, more]).toEqual([0, false, 0]);
	});

	it('has no direction for a home the member stands at', () => {
		const homes = [at('a', 10, 0), at('b', 40, 0)];
		expect(homesAround(homes, here).beside.map(({ listing }) => listing.id)).toEqual(['a']);
		// Nor for one within what the position may be off by.
		expect(homesAround(homes, { ...here, accuracy: 60 }).beside).toHaveLength(2);
	});

	it('shows the nearest alone when none is close, and nothing from another part of the country', () => {
		const homes = [at('a', 2000, 0), at('b', 3000, 0)];
		const { shown, far } = homesAround(homes, here);
		expect(shown.map(({ listing }) => listing.id)).toEqual(['a']);
		expect(far).toBe(true);
		const away = homesAround(homes, { lat: 59.3, lng: 18, accuracy: 10 });
		expect([away.shown.length, away.far]).toEqual([0, false]);
	});

	it('counts those there is no room for', () => {
		const homes = Array.from({ length: MOST_HOMES + 3 }, (_, i) => at(`${i}`, 100 + i * 20, 0));
		const { shown, more } = homesAround(homes, here);
		expect([shown.length, more]).toEqual([MOST_HOMES, 3]);
	});
});

describe('inRows', () => {
	it('stacks signs in the same direction, also across north', () => {
		const homes = [355, 2, 90, 4].map((bearing) => ({ bearing }));
		const { placed, left } = inRows(homes, 12, 5);
		expect(placed.map(({ row }) => row)).toEqual([0, 1, 0, 2]);
		expect(left).toBe(0);
	});

	it('leaves out what has no row', () => {
		const { placed, left } = inRows([{ bearing: 1 }, { bearing: 2 }, { bearing: 3 }], 12, 2);
		expect([placed.length, left]).toEqual([2, 1]);
	});
});
