import { parseCoordinates, type AreaCenter } from '#lib/area.ts';
import { formText } from '#lib/form.ts';
import { distanceKm } from '#lib/scoring.ts';
import { parseClockTime } from '#lib/transit.ts';
import type {
	CommuteTimeRow,
	PlaceCategory,
	PlaceRow,
	TravelMode,
	UserPreferences
} from '#lib/supabase/database.types.ts';

/**
 * Places and travel times (spec 7.8). A household adds its own places (work,
 * school, family) and each search area gets default places from
 * OpenStreetMap: the nearest grocery stores, health centre and hospital, the
 * bus station and the town centre (the area's own center). Travel times from
 * each listing to each visible place, walking, cycling and driving, are
 * computed once with OpenRouteService and cached in `commute_time`. Bus and
 * train times, to own places only, come from ResRobot (transit.ts).
 */

export const OWN_CATEGORIES = ['work', 'school', 'family', 'other'] as const;
export const DEFAULT_CATEGORIES = ['centre', 'grocery', 'health', 'bus'] as const;
/** The modes OpenRouteService's matrix answers for, to every visible place. */
export const MATRIX_MODES = ['walking', 'cycling', 'driving'] as const satisfies TravelMode[];
export const TRAVEL_MODES = [...MATRIX_MODES, 'transit'] as const satisfies TravelMode[];

export type MatrixMode = (typeof MATRIX_MODES)[number];

export type OwnCategory = (typeof OWN_CATEGORIES)[number];

/** OpenRouteService's profile for each mode. */
export const ORS_PROFILES: Record<MatrixMode, string> = {
	walking: 'foot-walking',
	cycling: 'cycling-regular',
	driving: 'driving-car'
};

/** At most this many own places per household (matches the database). */
export const MAX_OWN_PLACES = 20;

/** How far from an area's center default places are looked for. */
export const DEFAULT_PLACE_RADIUS_M = 5000;
/** The nearest few grocery stores are kept, so there is a choice. */
const GROCERY_COUNT = 3;

/** OpenRouteService takes at most 3,500 sources × destinations in one matrix request. */
export const MATRIX_MAX_ELEMENTS = 3500;
/** And no more sources than this in one request, to keep the body small. */
const MATRIX_MAX_SOURCES = 200;

// ---------------------------------------------------------------------------
// Default places from OpenStreetMap (Overpass)
// ---------------------------------------------------------------------------

/** The Overpass QL query for an area's default places. */
export function overpassQuery(center: AreaCenter, radiusM = DEFAULT_PLACE_RADIUS_M): string {
	const around = `(around:${Math.round(radiusM)},${center.lat.toFixed(5)},${center.lng.toFixed(5)})`;
	return [
		'[out:json][timeout:25];',
		'(',
		`nwr["shop"="supermarket"]${around};`,
		`nwr["healthcare"="centre"]${around};`,
		`nwr["amenity"="clinic"]${around};`,
		`nwr["amenity"="doctors"]${around};`,
		`nwr["amenity"="hospital"]${around};`,
		`nwr["amenity"="bus_station"]${around};`,
		`nwr["public_transport"="station"]["bus"="yes"]${around};`,
		');',
		'out center tags;'
	].join('\n');
}

/** One element of an Overpass answer (`out center tags`). */
export type OverpassElement = {
	type: 'node' | 'way' | 'relation';
	id: number;
	lat?: number;
	lon?: number;
	center?: { lat: number; lon: number };
	tags?: Record<string, string>;
};

export type DefaultPlace = {
	osmId: string;
	name: string;
	category: (typeof DEFAULT_CATEGORIES)[number];
	lat: number;
	lng: number;
};

type Candidate = DefaultPlace & { km: number; tags: Record<string, string> };

/**
 * Picks an area's default places from what Overpass found: the town centre
 * (the area's center), the nearest named grocery stores, the nearest health
 * centre and hospital, and the nearest bus station. Unnamed objects are
 * skipped: a place the household can't recognise is no help.
 */
export function chooseDefaultPlaces(
	elements: readonly OverpassElement[],
	center: AreaCenter,
	areaName: string
): DefaultPlace[] {
	const candidates: Candidate[] = [];
	for (const element of elements) {
		const tags = element.tags ?? {};
		const lat = element.lat ?? element.center?.lat;
		const lng = element.lon ?? element.center?.lon;
		const name = (tags.name ?? tags.brand ?? '').trim().slice(0, 100);
		if (lat === undefined || lng === undefined || !name) continue;
		candidates.push({
			osmId: `${element.type}/${element.id}`,
			name,
			category: 'centre',
			lat,
			lng,
			km: distanceKm(center, { lat, lng }),
			tags
		});
	}
	candidates.sort((a, b) => a.km - b.km || a.osmId.localeCompare(b.osmId));

	const nearest = (test: (tags: Record<string, string>) => boolean, count = 1) =>
		candidates.filter((c) => test(c.tags)).slice(0, count);

	const picked: Candidate[] = [
		...nearest((t) => t.shop === 'supermarket', GROCERY_COUNT).map((c) => ({
			...c,
			category: 'grocery' as const
		})),
		...nearest(
			(t) =>
				t.amenity !== 'hospital' &&
				(t.healthcare === 'centre' || t.amenity === 'clinic' || t.amenity === 'doctors')
		).map((c) => ({ ...c, category: 'health' as const })),
		...nearest((t) => t.amenity === 'hospital').map((c) => ({
			...c,
			category: 'health' as const
		})),
		...(nearest((t) => t.amenity === 'bus_station').length > 0
			? nearest((t) => t.amenity === 'bus_station')
			: nearest((t) => t.public_transport === 'station' && t.bus === 'yes')
		).map((c) => ({ ...c, category: 'bus' as const }))
	];

	const seen = new Set<string>();
	const places: DefaultPlace[] = [
		{ osmId: 'center', name: areaName.slice(0, 100), category: 'centre', ...center }
	];
	for (const { osmId, name, category, lat, lng } of picked) {
		if (seen.has(osmId)) continue;
		seen.add(osmId);
		places.push({ osmId, name, category, lat, lng });
	}
	return places;
}

// ---------------------------------------------------------------------------
// Travel time requests (OpenRouteService matrix)
// ---------------------------------------------------------------------------

/**
 * Splits sources into chunks so that each matrix request stays within
 * OpenRouteService's limit of sources × destinations.
 */
export function matrixChunks<T>(sources: readonly T[], destinationCount: number): T[][] {
	if (destinationCount <= 0) return [];
	const size = Math.max(
		1,
		Math.min(MATRIX_MAX_SOURCES, Math.floor(MATRIX_MAX_ELEMENTS / destinationCount))
	);
	const chunks: T[][] = [];
	for (let i = 0; i < sources.length; i += size) chunks.push(sources.slice(i, i + size));
	return chunks;
}

/** Seconds to minutes with one decimal, or null for no route. */
export function toMinutes(seconds: number | null | undefined): number | null {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return null;
	return Math.round(seconds / 6) / 10;
}

// ---------------------------------------------------------------------------
// Showing travel times
// ---------------------------------------------------------------------------

export type PlaceSummary = Pick<
	PlaceRow,
	'id' | 'name' | 'category' | 'lat' | 'lng' | 'is_default' | 'search_area_id' | 'arrive_by'
>;

export type TravelRow = {
	place: PlaceSummary;
	/** Minutes per mode; null when there is no route, undefined while not computed. */
	minutes: Partial<Record<TravelMode, number | null>>;
	/** What a bus and train time says besides its minutes; unset while not computed. */
	transit?: { changes: number | null; departures: number };
};

/** Own places first, then default places in a fixed order of category. */
export function sortPlaces<T extends Pick<PlaceRow, 'name' | 'category' | 'is_default'>>(
	places: readonly T[]
): T[] {
	const order: readonly PlaceCategory[] = [...OWN_CATEGORIES, ...DEFAULT_CATEGORIES];
	return [...places].sort(
		(a, b) =>
			Number(a.is_default) - Number(b.is_default) ||
			order.indexOf(a.category) - order.indexOf(b.category) ||
			a.name.localeCompare(b.name, 'sv')
	);
}

/** One row per place, with the travel times found for it. */
export function travelRows(
	places: readonly PlaceSummary[],
	times: readonly (Pick<CommuteTimeRow, 'place_id' | 'mode' | 'minutes'> &
		Partial<Pick<CommuteTimeRow, 'changes' | 'departures'>>)[]
): TravelRow[] {
	return sortPlaces(places).map((place) => {
		const row: TravelRow = { place, minutes: {} };
		for (const time of times) {
			if (time.place_id !== place.id) continue;
			row.minutes[time.mode] = time.minutes === null ? null : Number(time.minutes);
			if (time.mode === 'transit')
				row.transit = { changes: time.changes ?? null, departures: time.departures ?? 0 };
		}
		return row;
	});
}

/** Whether some place still lacks a time OpenRouteService can give. */
export function travelPending(rows: readonly TravelRow[]): boolean {
	return rows.some((row) => MATRIX_MODES.some((mode) => row.minutes[mode] === undefined));
}

/** Whether some own place still lacks a bus and train time (ResRobot). */
export function transitPending(rows: readonly TravelRow[]): boolean {
	return rows.some((row) => !row.place.is_default && row.minutes.transit === undefined);
}

// ---------------------------------------------------------------------------
// The commute factor's places (spec 6)
// ---------------------------------------------------------------------------

type CommuteChoice = Pick<UserPreferences, 'commute_mode' | 'commute_place_ids'>;

/** The member's commute settings, as the travel times are shown with. */
export type CommuteSettings = CommuteChoice &
	Pick<UserPreferences, 'weight_commute' | 'commute_max_min'>;

/**
 * The visible places a member's commute counts: the chosen ones, or every own
 * place when none is chosen, as `commute_minutes()` reads it. Bus and train
 * times exist for own places only.
 */
export function commutePlaces<T extends Pick<PlaceRow, 'id' | 'is_default'>>(
	visible: readonly T[],
	{ commute_mode, commute_place_ids }: CommuteChoice
): T[] {
	return visible.filter(
		(place) =>
			(commute_place_ids.length > 0 ? commute_place_ids.includes(place.id) : !place.is_default) &&
			(commute_mode !== 'transit' || !place.is_default)
	);
}

/** One commute place and the minutes to it; null without a route, undefined while not known yet. */
export type CommuteStop = { name: string; minutes: number | null | undefined };

/** The member's commute from one home, a stop per place that counts. */
export function commuteStops(rows: readonly TravelRow[], prefs: CommuteChoice): CommuteStop[] {
	const counted = new Set(
		commutePlaces(
			rows.map((row) => row.place),
			prefs
		).map((place) => place.id)
	);
	return rows
		.filter((row) => counted.has(row.place.id))
		.map((row) => ({ name: row.place.name, minutes: row.minutes[prefs.commute_mode] }));
}

/** Whole minutes and hours, as a duration is read: { hours: 1, minutes: 5 }. */
export function splitMinutes(minutes: number): { hours: number; minutes: number } {
	const total = Math.max(1, Math.round(minutes));
	return { hours: Math.floor(total / 60), minutes: total % 60 };
}

// ---------------------------------------------------------------------------
// The place form
// ---------------------------------------------------------------------------

/** When a trip should arrive unless the member says otherwise (matches the database). */
export const DEFAULT_ARRIVE_BY = '08:30';

export type PlaceInput = {
	name: string;
	category: OwnCategory;
	/** What the member typed: an address, or coordinates or a map link. */
	location: string;
	/** Set when the location is coordinates, so no lookup is needed. */
	coordinates: AreaCenter | null;
	/** When bus and train trips should arrive (HH:MM). */
	arriveBy: string;
};

/** A place's address as its form shows it, or its coordinates when it has none. */
export function placeLocation(place: Pick<PlaceRow, 'lat' | 'lng' | 'address'>): string {
	return place.address ?? `${place.lat}, ${place.lng}`;
}

export type PlaceFormErrors = Partial<Record<'name' | 'category' | 'location' | 'arrive_by', true>>;

export function parsePlaceForm(
	form: FormData
): { ok: true; value: PlaceInput } | { ok: false; errors: PlaceFormErrors } {
	const name = formText(form, 'name');
	const category = formText(form, 'category') as OwnCategory;
	const location = formText(form, 'location');
	// Not asked for while bus and train times are off.
	const arriveBy = parseClockTime(formText(form, 'arrive_by') || DEFAULT_ARRIVE_BY);
	const errors: PlaceFormErrors = {};
	if (name.length < 1 || name.length > 100) errors.name = true;
	if (!OWN_CATEGORIES.includes(category)) errors.category = true;
	if (location.length < 2 || location.length > 300) errors.location = true;
	if (!arriveBy) errors.arrive_by = true;
	if (Object.keys(errors).length > 0) return { ok: false, errors };
	return {
		ok: true,
		value: {
			name,
			category,
			location,
			coordinates: parseCoordinates(location),
			arriveBy: arriveBy!
		}
	};
}

// ---------------------------------------------------------------------------
// The commute factor's settings (spec 6)
// ---------------------------------------------------------------------------

export type CommuteInput = {
	commute_mode: TravelMode;
	commute_target_min: number;
	commute_max_min: number;
	commute_place_ids: string[];
	/** Absent when the form has no slider for it. */
	weight_commute?: number;
};

export type CommuteErrors = Partial<
	Record<'commute_mode' | 'commute_target_min' | 'commute_max_min', 'invalid' | 'below_target'> & {
		commute_place: 'none';
	}
>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function wholeMinutes(form: FormData, name: string, min: number, max: number): number | null {
	const raw = formText(form, name);
	if (!/^\d{1,3}$/.test(raw)) return null;
	const value = Number(raw);
	return value >= min && value <= max ? value : null;
}

/**
 * Reads a member's commute settings: the mode, the target and maximum
 * minutes (limits match the database), how much it weighs, and the places
 * that count: every own place, or the chosen ones among `visible` (the
 * household's visible places). By bus and train only own places count.
 */
export function parseCommuteForm(
	form: FormData,
	visible: readonly Pick<PlaceRow, 'id' | 'is_default'>[]
): { ok: true; value: CommuteInput } | { ok: false; errors: CommuteErrors } {
	const mode = formText(form, 'commute_mode') as TravelMode;
	const target = wholeMinutes(form, 'commute_target_min', 1, 180);
	const max = wholeMinutes(form, 'commute_max_min', 2, 240);
	const errors: CommuteErrors = {};
	if (!(TRAVEL_MODES as readonly string[]).includes(mode)) errors.commute_mode = 'invalid';
	if (target === null) errors.commute_target_min = 'invalid';
	if (max === null) errors.commute_max_min = 'invalid';
	else if (target !== null && max <= target) errors.commute_max_min = 'below_target';
	const known = visible
		.filter((place) => mode !== 'transit' || !place.is_default)
		.map((place) => place.id);
	const which = formText(form, 'commute_which');
	const ids =
		which === 'all'
			? []
			: form
					.getAll('commute_place')
					.map(String)
					.filter((id) => UUID.test(id) && known.includes(id));
	// None chosen would silently mean every own place.
	if (which === 'some' && ids.length === 0) errors.commute_place = 'none';
	if (Object.keys(errors).length > 0) return { ok: false, errors };
	const weight = wholeMinutes(form, 'weight_commute', 0, 10);
	return {
		ok: true,
		value: {
			commute_mode: mode,
			commute_target_min: target!,
			commute_max_min: max!,
			commute_place_ids: [...new Set(ids)],
			...(weight === null ? {} : { weight_commute: weight })
		}
	};
}
