import type { AreaCenter } from '#lib/area.ts';
import { distanceKm } from '#lib/scoring.ts';

/**
 * Bus and train travel times with ResRobot (spec 7.8, issue #197): which day
 * to ask about, the question, and reading the answer. ResRobot answers one
 * home and one place per call, so each pair is asked for once and kept in
 * `commute_time`. All times here are Swedish local time, as ResRobot's are.
 */

export const RESROBOT_TRIP_URL = 'https://api.resrobot.se/v2.1/trip';

/** Trips that arrive this long before the arrival time are counted. */
export const DEPARTURES_WINDOW_MIN = 120;
/** A trip that arrives earlier than this before the arrival time is no use. */
const MAX_WAIT_MIN = 6 * 60;
/** Most trips one call returns; a count this high means "at least". */
export const MAX_TRIPS = 6;

/** Trains, buses, metro, trams and ferries; not flights (1) or taxis (512). */
const PRODUCTS = 2 + 4 + 8 + 16 + 32 + 64 + 128 + 256;

// ---------------------------------------------------------------------------
// The day to ask about
// ---------------------------------------------------------------------------

/** Public holidays and eves that can fall on a Tuesday to Thursday, as MM-DD. */
const FIXED_HOLIDAYS = ['05-01', '06-06'];

/** Easter Sunday of a year as a UTC timestamp (the Gregorian computus). */
function easterSunday(year: number): number {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
	const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7;
	const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
	return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/** Whether buses run as on any other weekday: no holiday, and not around Christmas. */
function isOrdinary(date: Date): boolean {
	const monthDay = date.toISOString().slice(5, 10);
	if (monthDay >= '12-20' || monthDay <= '01-07') return false;
	if (FIXED_HOLIDAYS.includes(monthDay)) return false;
	// Ascension Day is the Thursday 39 days after Easter Sunday.
	return date.getTime() !== easterSunday(date.getUTCFullYear()) + 39 * 86_400_000;
}

/**
 * The days to ask about, best first (yyyy-mm-dd): the next ordinary Tuesday,
 * and the next ordinary Tuesday to Thursday or, last, any such weekday, in
 * case the Tuesday is after the timetable ends.
 */
export function transitDates(now: Date): string[] {
	const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(now);
	const days = Array.from({ length: 42 }, (_, i) => {
		const date = new Date(`${today}T00:00:00Z`);
		date.setUTCDate(date.getUTCDate() + i + 1);
		return date;
	});
	const midweek = days.filter((day) => day.getUTCDay() >= 2 && day.getUTCDay() <= 4);
	const picks = [
		midweek.find((day) => day.getUTCDay() === 2 && isOrdinary(day)),
		midweek.find(isOrdinary),
		midweek[0]
	];
	return [...new Set(picks.flatMap((day) => (day ? [day.toISOString().slice(0, 10)] : [])))];
}

// ---------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------

/** "08:30:00" from the database, or "08:30" from a form, as "08:30". */
export function clockTime(value: string): string {
	return value.slice(0, 5);
}

/** A time typed in a form as HH:MM, or null when it is not one. */
export function parseClockTime(value: string): string | null {
	return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
}

/** The time `minutes` before a clock time: "06:30" is 120 before "08:30". */
export function clockMinus(time: string, minutes: number): string {
	const [h, m] = time.split(':').map(Number);
	const total = (((h * 60 + m - minutes) % 1440) + 1440) % 1440;
	return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** The parameters of one trip search, without the key. Coordinates to about ten metres. */
export function tripParams(
	from: AreaCenter,
	to: AreaCenter,
	date: string,
	arriveBy: string,
	context?: string
): URLSearchParams {
	const params = new URLSearchParams({
		format: 'json',
		originCoordLat: from.lat.toFixed(4),
		originCoordLong: from.lng.toFixed(4),
		destCoordLat: to.lat.toFixed(4),
		destCoordLong: to.lng.toFixed(4),
		date,
		time: clockTime(arriveBy),
		searchForArrival: '1',
		numF: String(MAX_TRIPS),
		products: String(PRODUCTS),
		passlist: '0'
	});
	if (context) params.set('context', context);
	return params;
}

// ---------------------------------------------------------------------------
// The answer
// ---------------------------------------------------------------------------

type TripPoint = { date?: string; time?: string };
type TripLeg = { type?: string; Origin?: TripPoint; Destination?: TripPoint };

/** ResRobot's answer to a trip search, as far as it is read here. */
export type TripAnswer = {
	Trip?: { duration?: string; LegList?: { Leg?: TripLeg[] } }[];
	/** Context for a new search with earlier trips. */
	scrB?: string;
	errorCode?: string;
	errorText?: string;
};

export type TransitTime = {
	/** Null when no trip was found. */
	minutes: number | null;
	/** Null when no trip was found, or when it is quicker to walk all the way. */
	changes: number | null;
	/** Trips by bus or train that arrive in the two hours before the arrival time. */
	departures: number;
};

export const NO_TRIP: TransitTime = { minutes: null, changes: null, departures: 0 };

/** "PT1H12M" or "P1DT2H" in minutes, or null when it is not a duration. */
export function durationMinutes(value: string | undefined): number | null {
	const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(value ?? '');
	if (!match || !/\d/.test(value!)) return null;
	const [, days, hours, minutes] = match.map((part) => Number(part ?? 0));
	return days * 1440 + hours * 60 + minutes;
}

/** A local date and time as minutes, to compare two of them. */
function localMinutes(date: string | undefined, time: string | undefined): number | null {
	const ms = Date.parse(`${date}T${(time ?? '').slice(0, 5)}:00Z`);
	return Number.isFinite(ms) ? ms / 60_000 : null;
}

/**
 * Reads a trip search: the quickest trip that arrives in the two hours before
 * the arrival time, or else the one that arrives last before that (within six
 * hours). Trips that arrive too late are left out. Null when nothing in the
 * answer arrives in time.
 */
export function readTrips(answer: TripAnswer, date: string, arriveBy: string): TransitTime | null {
	const target = localMinutes(date, arriveBy);
	if (target === null) return null;
	const trips = (answer.Trip ?? []).flatMap((trip) => {
		const legs = trip.LegList?.Leg ?? [];
		const start = legs[0]?.Origin;
		const end = legs.at(-1)?.Destination;
		const arrives = localMinutes(end?.date, end?.time);
		const departs = localMinutes(start?.date, start?.time);
		if (arrives === null) return [];
		const minutes = durationMinutes(trip.duration) ?? (departs === null ? null : arrives - departs);
		const early = target - arrives;
		if (minutes === null || early < 0 || early > MAX_WAIT_MIN) return [];
		return [{ minutes, early, rides: legs.filter((leg) => leg.type === 'JNY').length }];
	});
	if (trips.length === 0) return null;

	const inWindow = trips.filter((trip) => trip.early <= DEPARTURES_WINDOW_MIN);
	const best =
		inWindow.length > 0
			? inWindow.reduce((a, b) =>
					b.minutes < a.minutes || (b.minutes === a.minutes && b.early < a.early) ? b : a
				)
			: trips.reduce((a, b) => (b.early < a.early ? b : a));
	return {
		minutes: best.minutes,
		changes: best.rides > 0 ? best.rides - 1 : null,
		departures: inWindow.filter((trip) => trip.rides > 0).length
	};
}

/** Error codes that say this pair has no trip, so the answer can be kept. */
const NO_TRIP_CODES = ['SVC_NO_RESULT', 'SVC_NO_MATCH', 'SVC_LOC', 'SVC_LOC_ARR', 'SVC_LOC_DEP'];

export function isNoTrip(code: string | undefined): boolean {
	return code !== undefined && NO_TRIP_CODES.includes(code);
}

/** Closer than this the walk is worked out here: ResRobot fails on very short trips. */
const WALK_KM = 0.5;

/**
 * The walk to a place too close for a bus, or null when it is further away:
 * the straight line and a third, at 4.5 km an hour.
 */
export function shortWalk(from: AreaCenter, to: AreaCenter): TransitTime | null {
	const km = distanceKm(from, to);
	if (km >= WALK_KM) return null;
	return {
		minutes: Math.max(1, Math.round(((km * 4) / 3 / 4.5) * 60)),
		changes: null,
		departures: 0
	};
}
