/**
 * When the sun can reach a balcony or a window (spec 7.18), from the position
 * and the date alone. Trees, hills and other buildings are not counted, so
 * this is the most sun there can be.
 */

export const FACINGS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Facing = (typeof FACINGS)[number];

/** The time the hours are shown in: the app covers Sweden only. */
export const SUN_TIME_ZONE = 'Europe/Stockholm';

export function isFacing(value: unknown): value is Facing {
	return (FACINGS as readonly unknown[]).includes(value);
}

/** Compass degrees of the way a wall faces. */
export function facingDegrees(facing: Facing): number {
	return FACINGS.indexOf(facing) * 45;
}

/** Lower than this, the sun is behind whatever stands on the horizon. */
const MIN_ELEVATION = 3;
/** Farther to the side than this, the sun only grazes the wall. */
const MAX_TURN = 75;

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
/** Noon UTC on 1 January 2000, which the formulas count days from. */
const J2000_MS = Date.UTC(2000, 0, 1, 12);

/**
 * The sun's height over the horizon and its compass direction, in degrees.
 * The usual low-precision formulas, right to a fraction of a degree.
 */
export function sunPosition(at: number, lat: number, lng: number): Sun {
	const days = (at - J2000_MS) / DAY_MS;
	const anomaly = (357.5291 + 0.98560028 * days) * RAD;
	const longitude =
		anomaly +
		(1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly)) *
			RAD +
		(102.9372 + 180) * RAD;
	const tilt = 23.4393 * RAD;
	const declination = Math.asin(Math.sin(longitude) * Math.sin(tilt));
	const ascension = Math.atan2(Math.sin(longitude) * Math.cos(tilt), Math.cos(longitude));
	const hour = (280.4606 + 360.9856474 * days + lng) * RAD - ascension;
	const phi = lat * RAD;
	const elevation = Math.asin(
		Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour)
	);
	const fromSouth = Math.atan2(
		Math.sin(hour),
		Math.cos(hour) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi)
	);
	return { elevation: elevation / RAD, azimuth: (((fromSouth / RAD + 180) % 360) + 360) % 360 };
}

/** Around the equinox and the solstices. The year makes no visible difference. */
export const SUN_DAYS = [
	{ month: 'march', date: '2026-03-21' },
	{ month: 'june', date: '2026-06-21' },
	{ month: 'december', date: '2026-12-21' }
] as const;

export type SunMonth = (typeof SUN_DAYS)[number]['month'];

export type SunDay = {
	month: SunMonth;
	/** Added up from the windows. */
	minutes: number;
	/** ISO times, to the nearest quarter of an hour. */
	windows: { from: string; to: string }[];
};

const STEP_MS = 5 * 60_000;
const QUARTER_MS = 15 * 60_000;

export type Sun = { elevation: number; azimuth: number };

/** When on a day the sun reaches a place; `lit` says it for one position of the sun. */
export function sunWindows(
	lat: number,
	lng: number,
	date: string,
	lit: (sun: Sun) => boolean
): Omit<SunDay, 'month'> {
	// Midnight in Swedish summer time; in winter it is 23:00, as dark.
	const start = Date.parse(`${date}T00:00:00Z`) - 2 * 3_600_000;
	const windows: { from: number; to: number }[] = [];
	let from: number | null = null;
	for (let at = start; at <= start + DAY_MS; at += STEP_MS) {
		const sun = sunPosition(at, lat, lng);
		if (sun.elevation >= MIN_ELEVATION && at < start + DAY_MS && lit(sun)) from ??= at;
		else if (from !== null) {
			windows.push({ from, to: at });
			from = null;
		}
	}
	const quarter = (ms: number) => Math.round(ms / QUARTER_MS) * QUARTER_MS;
	const shown: typeof windows = [];
	for (const window of windows) {
		const [from, to] = [quarter(window.from), quarter(window.to)];
		const last = shown.at(-1);
		// A few minutes without sun do not show in quarters of an hour.
		if (last && from <= last.to) last.to = Math.max(last.to, to);
		else if (to > from) shown.push({ from, to });
	}
	// Added up from the times shown, so the two agree.
	const total = shown.reduce((sum, window) => sum + window.to - window.from, 0);
	return {
		minutes: total / 60_000,
		windows: shown.map((window) => ({
			from: new Date(window.from).toISOString(),
			to: new Date(window.to).toISOString()
		}))
	};
}

/** Whether the sun shines on a wall that faces a way (compass degrees), and does not only graze it. */
export const shinesOn = (sun: Sun, wall: number) =>
	Math.abs(((((sun.azimuth - wall) % 360) + 540) % 360) - 180) <= MAX_TURN;

/** The possible sun on a wall facing one way, on a day in March, June and December. */
export function possibleSun(lat: number, lng: number, facing: Facing): SunDay[] {
	const wall = facingDegrees(facing);
	return SUN_DAYS.map(({ month, date }) => ({
		month,
		...sunWindows(lat, lng, date, (sun) => shinesOn(sun, wall))
	}));
}

const WAY =
	'(?:(?:syd|nord)[-\\s]?(?:väst(?:er)?|öst(?:er)?|ost)|söder|syd|norr|nord|väst(?:er)?|öst(?:er)?)';
const JOIN = '\\s*(?:-\\s*)?(?:och|samt|eller|/|,|&|till)\\s*(?:mot\\s+)?';
const WAY_EN = '(?:(?:north|south)[-\\s]?(?:west|east)|north|south|west|east)';
const JOIN_EN = '\\s*(?:-\\s*)?(?:and|or|/|,|&|to)\\s*';
const START = '(?<!\\p{L})';
const END = '(?!\\p{L})';
const OUTDOORS = '(?:balkong|uteplats|terrass|altan|loggia)\\p{L}*';

/**
 * How a listing says it: "sydvästläge", "söderbalkong", "västervänd uteplats",
 * "balkong mot sydväst", "south-facing balcony", "balcony facing west". With
 * two ways joined ("söder- och västerläge") both are caught.
 */
const FACING_PATTERNS = [
	`${START}(?:(${WAY})${JOIN})?(${WAY})(?:läge\\p{L}*|vän[dt]\\p{L}*|balkong\\p{L}*)`,
	`${START}${OUTDOORS}[^.!?\\n]{0,40}?\\s(?:mot|åt)\\s+(${WAY})(?:${JOIN}(${WAY}))?${END}`,
	`${START}(?:(${WAY_EN})${JOIN_EN})?(${WAY_EN})[-\\s]facing${END}`,
	`${START}(?:balcony|terrace|patio)[^.!?\\n]{0,40}?\\sfacing\\s+(${WAY_EN})(?:${JOIN_EN}(${WAY_EN}))?${END}`
].map((pattern) => new RegExp(pattern, 'giu'));

function toFacing(words: string): Facing {
	const text = words.toLowerCase();
	const northSouth = /^(syd|söder|south)/.test(text) ? 's' : /^(nor)/.test(text) ? 'n' : '';
	const eastWest = /(väst|west)/.test(text) ? 'w' : /(öst|ost|east)/.test(text) ? 'e' : '';
	return `${northSouth}${eastWest}` as Facing;
}

/**
 * The way the balcony faces when the listing's text says it plainly. Null when
 * it says nothing, or more than one way: the member then picks.
 */
export function detectFacing(text: string): Facing | null {
	const found = new Set<Facing>();
	for (const pattern of FACING_PATTERNS)
		for (const [, ...ways] of text.matchAll(pattern))
			for (const way of ways) if (way) found.add(toFacing(way));
	return found.size === 1 ? [...found][0] : null;
}
