import { describe, expect, it } from 'vitest';
import { detectFacing, FACINGS, isFacing, possibleSun, sunPosition, sunWindows } from './sun.ts';

// A made-up home in the far south of Sweden, and one north of the Arctic Circle.
const SOUTH = [55.5, 14] as const;
const NORTH = [68, 20] as const;

const hours = (place: readonly [number, number], facing: (typeof FACINGS)[number]) =>
	Object.fromEntries(possibleSun(...place, facing).map((day) => [day.month, day.minutes / 60]));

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

describe('sunWindows', () => {
	it('leaves out a gap that is too short to show', () => {
		// In shade while the sun goes from 180° to 181°, about four minutes.
		const { windows } = sunWindows(
			59.3,
			18,
			'2026-03-21',
			({ azimuth }) => azimuth > 150 && azimuth < 210 && !(azimuth > 180 && azimuth < 181)
		);
		expect(windows).toHaveLength(1);
	});
});

describe('possibleSun', () => {
	it('leaves out sun near the horizon and light that only grazes the wall', () => {
		// The day is seven hours; the sun is 3 degrees up for less than that.
		expect(hours(SOUTH, 's').december).toBeGreaterThan(4.5);
		expect(hours(SOUTH, 's').december).toBeLessThan(6.5);
		expect(hours(SOUTH, 'se').december).toBeLessThan(hours(SOUTH, 's').december);
		expect(hours(SOUTH, 'n').december).toBe(0);
	});

	it('adds up the times it shows', () => {
		for (const facing of FACINGS)
			for (const day of possibleSun(...SOUTH, facing))
				expect(day.minutes).toBe(
					day.windows.reduce((sum, w) => sum + Date.parse(w.to) - Date.parse(w.from), 0) / 60_000
				);
	});

	it('gives a north wall the early morning and late evening in June', () => {
		const june = possibleSun(...SOUTH, 'n')[1];
		expect(june.windows).toHaveLength(2);
		expect(june.windows[0].to < june.windows[1].from).toBe(true);
	});

	it('gives east the morning and west the afternoon', () => {
		const [east] = possibleSun(...SOUTH, 'e')[0].windows;
		const [west] = possibleSun(...SOUTH, 'w')[0].windows;
		expect(east.to < west.from).toBe(true);
		// The two mirror each other around the sun's noon.
		expect(Math.abs(hours(SOUTH, 'e').march - hours(SOUTH, 'w').march)).toBeLessThanOrEqual(0.25);
	});

	it('copes with midnight sun and a day without sunrise', () => {
		expect(hours(NORTH, 'n').june).toBeGreaterThan(6);
		expect(hours(NORTH, 's').december).toBe(0);
	});
});

describe('detectFacing', () => {
	it.each([
		['Rymlig balkong i sydvästläge.', 'sw'],
		['Balkong i soligt söderläge', 's'],
		['Inglasad balkong mot söder', 's'],
		['En stor uteplats med kvällssol mot väster.', 'w'],
		['Västervänd uteplats', 'w'],
		['Härlig söderbalkong', 's'],
		['Balkongen vetter åt nordost', 'ne'],
		['Terrass i syd-västläge och balkong mot sydväst', 'sw'],
		['A south-facing balcony', 's'],
		['Balcony facing south-west', 'sw']
	])('%s', (text, expected) => {
		expect(detectFacing(text)).toBe(expected);
	});

	it.each([
		'Ljus trea med balkong',
		'Balkong i söder- och västerläge',
		'Balkong mot söder och väster',
		'Balkong mot söder. Uteplats mot norr.',
		'Balkong mot gården, nära Södermalm',
		'Balkong. Tåg mot öster går från stationen.',
		'Söderport 4, lägenhet på Västergatan'
	])('leaves it to the member: %s', (text) => {
		expect(detectFacing(text)).toBeNull();
	});
});

describe('isFacing', () => {
	it('accepts only the eight directions', () => {
		expect(FACINGS.every(isFacing)).toBe(true);
		expect(isFacing('up')).toBe(false);
		expect(isFacing(null)).toBe(false);
	});
});
