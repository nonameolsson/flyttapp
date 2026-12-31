import { describe, expect, it } from 'vitest';
import {
	clockMinus,
	durationMinutes,
	parseClockTime,
	readTrips,
	shortWalk,
	transitDates,
	tripParams
} from './transit.ts';

describe('transitDates', () => {
	it('takes the next Tuesday, never today', () => {
		expect(transitDates(new Date('2027-02-10T12:00:00Z'))[0]).toBe('2027-02-16');
		expect(transitDates(new Date('2027-02-16T12:00:00Z'))[0]).toBe('2027-02-23');
	});

	it('goes by the Swedish date', () => {
		// Already Tuesday the 16th in Sweden.
		expect(transitDates(new Date('2027-02-15T23:30:00Z'))[0]).toBe('2027-02-23');
	});

	it('skips Christmas, New Year and holidays that fall on a Tuesday', () => {
		expect(transitDates(new Date('2026-12-21T12:00:00Z'))).toEqual(['2027-01-12', '2026-12-22']);
		// 6 June 2028 is a Tuesday, and 1 May 2029 too.
		expect(transitDates(new Date('2028-06-02T12:00:00Z'))[0]).toBe('2028-06-13');
		expect(transitDates(new Date('2029-04-28T12:00:00Z'))[0]).toBe('2029-05-08');
	});

	it('falls back on another midweek day, but not Ascension Day', () => {
		// Ascension Day is Thursday 6 May 2027.
		expect(transitDates(new Date('2027-05-05T12:00:00Z'))).toEqual(['2027-05-11', '2027-05-06']);
		expect(transitDates(new Date('2027-02-10T12:00:00Z'))).toEqual(['2027-02-16', '2027-02-11']);
	});
});

describe('times', () => {
	it('reads clock times and counts back from them', () => {
		expect(parseClockTime('08:30')).toBe('08:30');
		expect(parseClockTime('24:00')).toBeNull();
		expect(clockMinus('08:30', 120)).toBe('06:30');
		expect(clockMinus('00:30', 120)).toBe('22:30');
	});

	it('reads ISO 8601 durations', () => {
		expect(durationMinutes('PT1H12M')).toBe(72);
		expect(durationMinutes('PT45M')).toBe(45);
		expect(durationMinutes('P1DT2H')).toBe(1560);
		expect(durationMinutes('PT')).toBeNull();
		expect(durationMinutes(undefined)).toBeNull();
	});
});

describe('tripParams', () => {
	it('asks for trips that arrive by the time, and says nothing else', () => {
		const params = tripParams(
			{ lat: 55.123456, lng: 14.2 },
			{ lat: 55.6, lng: 14.35 },
			'2027-01-12',
			'08:30:00'
		);
		expect(Object.fromEntries(params)).toEqual({
			format: 'json',
			originCoordLat: '55.1235',
			originCoordLong: '14.2000',
			destCoordLat: '55.6000',
			destCoordLong: '14.3500',
			date: '2027-01-12',
			time: '08:30',
			searchForArrival: '1',
			numF: '6',
			products: '510',
			passlist: '0'
		});
	});
});

const DATE = '2027-01-12';
/** A made-up trip: a walk to the stop, then `rides` vehicles. */
function trip(departs: string, arrives: string, duration: string, rides = 1) {
	const at = (time: string) => ({ date: DATE, time: `${time}:00` });
	const legs = [
		{ type: 'WALK', Origin: at(departs), Destination: at(departs) },
		...Array.from({ length: rides }, () => ({
			type: 'JNY',
			Origin: at(departs),
			Destination: at(arrives)
		}))
	];
	return { duration, LegList: { Leg: legs } };
}

describe('readTrips', () => {
	it('takes the quickest trip in the two hours before, and counts them', () => {
		const answer = {
			Trip: [
				trip('07:02', '08:20', 'PT1H18M', 2),
				trip('06:40', '07:28', 'PT48M', 1),
				trip('05:00', '05:40', 'PT40M', 1),
				trip('08:00', '08:45', 'PT45M', 1)
			]
		};
		expect(readTrips(answer, DATE, '08:30:00')).toEqual({ minutes: 48, changes: 0, departures: 2 });
	});

	it('takes the last one before that when none arrives in the two hours', () => {
		const answer = {
			Trip: [trip('04:00', '04:30', 'PT30M'), trip('05:00', '06:10', 'PT1H10M', 3)]
		};
		expect(readTrips(answer, DATE, '08:30')).toEqual({ minutes: 70, changes: 2, departures: 0 });
	});

	it('says when walking all the way is quicker', () => {
		const answer = {
			Trip: [trip('08:10', '08:30', 'PT20M', 0), trip('07:40', '08:25', 'PT45M', 1)]
		};
		expect(readTrips(answer, DATE, '08:30')).toEqual({ minutes: 20, changes: null, departures: 1 });
	});

	it('finds nothing in an empty answer or one with only late trips', () => {
		expect(readTrips({}, DATE, '08:30')).toBeNull();
		expect(readTrips({ Trip: [trip('08:31', '09:00', 'PT29M')] }, DATE, '08:30')).toBeNull();
		// The evening before is no use for the morning.
		const late = trip('22:00', '23:00', 'PT1H');
		expect(readTrips({ Trip: [late] }, '2027-01-13', '08:30')).toBeNull();
	});
});

describe('shortWalk', () => {
	it('works out the walk to a place nearby, and leaves the rest to ResRobot', () => {
		const home = { lat: 55.5, lng: 14.3 };
		expect(shortWalk(home, { lat: 55.503, lng: 14.3 })).toEqual({
			minutes: 6,
			changes: null,
			departures: 0
		});
		expect(shortWalk(home, { lat: 55.51, lng: 14.3 })).toBeNull();
	});
});
