import { describe, expect, it } from 'vitest';
import { FACINGS, isFacing, possibleSun, sunPosition } from './sun.ts';

// A made-up home in the far south of Sweden, and one north of the Arctic Circle.
const SOUTH = [55.5, 14] as const;
const NORTH = [68, 20] as const;

const hours = (place: readonly [number, number], facing: (typeof FACINGS)[number]) =>
	Object.fromEntries(possibleSun(...place, facing).map((day) => [day.month, day.hours]));

describe('sunPosition', () => {
	it('stands as high at noon as the latitude and the tilt of the earth say', () => {
		// The sun's noon at 15° east is about 11:00 UTC.
		const noon = (date: string) => sunPosition(Date.parse(`${date}T11:00:00Z`), 55.5, 15);
		expect(noon('2026-06-21').elevation).toBeCloseTo(90 - 55.5 + 23.4, 0);
		expect(noon('2026-12-21').elevation).toBeCloseTo(90 - 55.5 - 23.4, 0);
		expect(Math.abs(noon('2026-12-21').azimuth - 180)).toBeLessThan(2);
	});

	it('rises in the east and sets in the west at the equinox', () => {
		expect(
			Math.abs(sunPosition(Date.parse('2026-03-21T05:10:00Z'), 55.5, 14).azimuth - 90)
		).toBeLessThan(3);
		expect(
			Math.abs(sunPosition(Date.parse('2026-03-21T17:20:00Z'), 55.5, 14).azimuth - 270)
		).toBeLessThan(3);
	});
});

describe('possibleSun', () => {
	it('gives a south wall the whole short day in December and a north wall none', () => {
		expect(hours(SOUTH, 's').december).toBeCloseTo(7, 0);
		expect(hours(SOUTH, 'n').december).toBe(0);
	});

	it('gives a north wall the early morning and late evening in June', () => {
		const june = possibleSun(...SOUTH, 'n')[1];
		expect(june.windows).toHaveLength(2);
		expect(june.windows[0].to < june.windows[1].from).toBe(true);
	});

	it('gives east the morning and west the rest of the day', () => {
		const [march] = possibleSun(...SOUTH, 'e');
		// Sunrise a little after six, and round the corner about noon, Swedish winter time.
		expect(march.windows).toEqual([
			{ from: '2026-03-21T05:15:00.000Z', to: '2026-03-21T11:15:00.000Z' }
		]);
		expect(hours(SOUTH, 'e').march + hours(SOUTH, 'w').march).toBeCloseTo(12, 0);
	});

	it('copes with midnight sun and a day without sunrise', () => {
		expect(hours(NORTH, 'n').june + hours(NORTH, 's').june).toBeCloseTo(24, 0);
		expect(hours(NORTH, 's').december).toBe(0);
	});
});

describe('isFacing', () => {
	it('accepts only the eight directions', () => {
		expect(FACINGS.every(isFacing)).toBe(true);
		expect(isFacing('up')).toBe(false);
		expect(isFacing(null)).toBe(false);
	});
});
