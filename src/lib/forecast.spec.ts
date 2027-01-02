import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartForecast } from '#lib/supabase/database.types.ts';
import {
	forecastMade,
	risksIn,
	risksOf,
	riskyParts,
	weatherLabel,
	weatherPieces,
	weatherOf,
	weatherSays,
	type Weather
} from './forecast.ts';

// Before every forecast here is a day old.
beforeEach(
	() => void vi.useFakeTimers({ now: new Date('2027-01-14T12:00:00Z'), toFake: ['Date'] })
);
afterEach(() => void vi.useRealTimers());
type Hour = PartForecast['hours'][number];
const hour = (from: number, to: number, values: Partial<Hour> = {}): Hour => ({
	from,
	to,
	temp: 6,
	chance: 0,
	frozen: null,
	gust: 5,
	...values
});
const forecast = (hours: Hour[], made_at = '2027-01-14T06:00:00Z'): PartForecast => ({
	town: 'Exempelstad',
	made_at,
	hours
});
const part = (starts_at: string | null, ends_at: string | null, hours: Hour[]) => ({
	day: '2027-01-16',
	starts_at,
	ends_at,
	forecast: forecast(hours)
});
const weather: Weather = {
	town: 'Exempelstad',
	madeAt: '2027-01-14T06:00:00Z',
	low: 5,
	high: 7,
	chance: 0,
	falls: ['rain'],
	icy: false,
	gust: 5
};

describe('weatherOf', () => {
	const day = [
		hour(1, 7, { temp: -9, chance: 90, gust: 30 }),
		hour(7, 13, { temp: 2, chance: 20 }),
		hour(13, 19, { temp: 4.6, chance: 70, frozen: 10, gust: 15.6 }),
		hour(19, 25, { temp: 1, chance: 100, frozen: 100 })
	];

	it('is only about the hours of the part', () => {
		expect(weatherOf(part('09:00:00', '12:00:00', day))).toMatchObject({ low: 2, chance: 20 });
		expect(weatherOf(part('12:00', '15:30', day))).toEqual({
			...weather,
			low: 2,
			high: 5,
			chance: 70,
			gust: 16
		});
	});

	it('takes the day when no time is known, and four hours when one is', () => {
		expect(weatherOf(part(null, null, day))).toMatchObject({ low: 1, high: 5, chance: 90 });
		expect(weatherOf(part('08:00', null, day))).toMatchObject({ chance: 20 });
		expect(weatherOf(part(null, '18:00', day))).toMatchObject({ low: 5, chance: 70 });
	});

	it('is not half a forecast, and nothing once the part is over', () => {
		expect(weatherOf(part('10:00', '20:00', day.slice(0, 3)))).toBeNull();
		expect(weatherOf(part('08:00', '12:00', [hour(13, 14)]))).toBeNull();
		expect(weatherOf({ ...part('08:00', '12:00', []), forecast: null })).toBeNull();
		expect(weatherOf({ day: '2027-01-16', starts_at: null, ends_at: null })).toBeNull();
	});

	it('follows what is left of a part that is under way', () => {
		expect(weatherOf(part('08:00', '12:00', [hour(11, 12, { temp: 3 })]))).toMatchObject({
			low: 3
		});
	});

	it('knows snow from rain', () => {
		const falls = (values: Partial<Hour>) =>
			weatherOf(part('08:00', '12:00', [hour(7, 13, { chance: 50, ...values })]))?.falls;
		expect(falls({ frozen: 90 })).toEqual(['snow']);
		expect(falls({ frozen: 50 })).toEqual(['sleet']);
		expect(falls({ frozen: 0 })).toEqual(['rain']);
		expect(falls({ temp: -2 })).toEqual(['snow']);
		expect(falls({ temp: 2 })).toEqual(['rain']);
	});
});

describe('what a forecast can say', () => {
	const of = (...hours: Hour[]) => weatherOf(part('08:00', '12:00', hours));

	it('counts the chance as it is said, and is never sure', () => {
		expect(of(hour(7, 13, { chance: 57 }))).toMatchObject({ chance: 60 });
		expect(risksOf(of(hour(7, 13, { chance: 57 }))!)).toEqual(['rain']);
		expect(of(hour(7, 13, { chance: 100 }))).toMatchObject({ chance: 90 });
	});

	it('names all that is likely to fall', () => {
		const both = of(hour(7, 10, { chance: 70 }), hour(10, 13, { chance: 65, frozen: 100 }))!;
		expect(weatherSays(both, 'sv')).toContain('risk för regn eller snö');
	});

	it('is icy only when it may be wet, around zero', () => {
		expect(of(hour(7, 13, { temp: 1 }))).toMatchObject({ icy: false });
		expect(of(hour(7, 13, { temp: 1, chance: 20 }))).toMatchObject({ icy: true });
		expect(of(hour(7, 13, { temp: 1.4, chance: 90 }))).toMatchObject({ icy: false });
		expect(of(hour(7, 13, { temp: -9, chance: 90 }))).toMatchObject({ icy: false });
	});

	it('is nothing with a gap, or when it is more than a day old', () => {
		expect(of(hour(7, 9), hour(10, 13))).toBeNull();
		const some = part('08:00', '12:00', [hour(7, 13)]);
		expect(weatherOf(some, Date.parse('2027-01-15T05:59:00Z'))).not.toBeNull();
		expect(weatherOf(some, Date.parse('2027-01-15T06:01:00Z'))).toBeNull();
	});
});

describe('the line', () => {
	it('says temperature and the risk, to the nearest ten', () => {
		expect(weatherSays({ ...weather, chance: 70 }, 'sv')).toBe(
			'5 till 7\u00a0°C, 70\u00a0%\u00a0risk för regn'
		);
		expect(
			weatherSays({ ...weather, low: -3, high: -3, chance: 30, falls: ['snow'], icy: true }, 'en')
		).toBe('−3\u00a0°C, 30%\u00a0risk of snow, may be icy');
		expect(weatherSays({ ...weather, chance: 10 }, 'sv')).toBe(
			'5 till 7\u00a0°C, troligen uppehåll'
		);
	});

	it('names the wind only when it is strong', () => {
		expect(weatherSays({ ...weather, gust: 14 }, 'sv')).not.toContain('byar');
		expect(weatherSays({ ...weather, gust: 18 }, 'sv')).toContain('byar upp till 18\u00a0m/s');
	});

	it('names the town, but not where it stands beside it already', () => {
		const timed = part('08:00', '12:00', [hour(7, 13)]);
		expect(weatherLabel(timed, 'sv')).toBe('Väder i Exempelstad:');
		expect(weatherLabel(timed, 'sv', 'exempelstad, centrum')).toBe('Väder:');
		expect(weatherLabel(timed, 'sv', 'Exempelby')).toBe('Väder i Exempelstad:');
	});

	it('says which hours it is about when the part has none', () => {
		expect(weatherLabel(part(null, null, []), 'sv')).toBe('Väder i Exempelstad kl. 08–20:');
		expect(weatherLabel(part(null, null, []), 'en', 'Exempelstad')).toBe('Weather 08:00–20:00:');
	});

	it('marks only what is a clear risk', () => {
		const risky = weatherPieces({ ...weather, chance: 30, gust: 16 }, 'sv').filter(
			(one) => one.risky
		);
		expect(risky.map(({ text }) => text)).toEqual(['byar upp till 16\u00a0m/s']);
	});

	it('says when the oldest shown was made, in Sweden', () => {
		const some = part('08:00', '12:00', [hour(7, 13)]);
		const older = { ...some, forecast: forecast([hour(7, 13)], '2027-01-14T03:00:00+00:00') };
		expect(forecastMade([some, older], 'sv')).toBe('14 januari kl. 04:00');
		expect(forecastMade([{ ...some, forecast: forecast([]) }], 'sv')).toBeNull();
	});
});

describe('a clear risk', () => {
	it('is likely rain or snow, strong gusts, or around zero', () => {
		expect(risksOf(weather)).toEqual([]);
		expect(risksOf({ ...weather, chance: 50, gust: 14 })).toEqual([]);
		expect(risksOf({ ...weather, chance: 60, gust: 15 })).toEqual(['rain', 'wind']);
		expect(risksOf({ ...weather, chance: 80, falls: ['snow'], icy: true })).toEqual([
			'snow',
			'ice'
		]);
	});

	it('is of the parts soon, each risk once', () => {
		const wet = part('08:00', '12:00', [hour(7, 13, { chance: 80, frozen: 0 })]);
		const dry = part('13:00', '15:00', [hour(13, 19)]);
		expect(riskyParts([wet, dry], '2027-01-14')).toEqual([wet]);
		expect(riskyParts([wet], '2027-01-10')).toEqual([]);
		expect(riskyParts([wet], '2027-01-17')).toEqual([]);
		expect(risksIn([wet, wet, dry])).toEqual(['rain']);
	});
});
