import type { SupabaseClient } from '@supabase/supabase-js';
import { ORS_API_KEY } from '$app/env/private';
import type { AreaCenter } from '#lib/area.ts';
import { addressParams, readCandidates, type AddressCandidate } from '#lib/geocode.ts';
import {
	chooseDefaultPlaces,
	commutePlaces,
	matrixChunks,
	ORS_PROFILES,
	overpassQuery,
	toMinutes,
	transitPending,
	travelPending,
	travelRows,
	type MatrixMode,
	type OverpassElement,
	type TravelRow
} from '#lib/places.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { recordApiUsage } from './api-usage.ts';
import { queryOverpass, timeLimit } from './overpass.ts';
import { USER_AGENT } from './sources/types.ts';
import { createAdminClient } from './supabase.ts';
import { computeTransitTimes, transitEnabled, transitQuotaUsedUp } from './transit.ts';

/**
 * Places and travel times on the server (spec 7.8): default places from
 * OpenStreetMap (Overpass), addresses from OpenRouteService's geocoder, and
 * travel times from OpenRouteService's matrix, saved in `commute_time` so
 * each is asked for once. Nothing about a household goes to these services
 * other than coordinates and the address a member typed. The address of a
 * fetched home without a position is looked up too (spec 5).
 */

type Admin = SupabaseClient<Database>;
type Fetch = typeof fetch;

// HeiGIT moved the OpenRouteService API from api.openrouteservice.org (now
// 410 Gone) to api.heigit.org, one path per service; the same key works.
const ORS_GEOCODE_URL = 'https://api.heigit.org/pelias/v1/search';
const ORS_MATRIX_URL = 'https://api.heigit.org/openrouteservice/v2/matrix';

/** Whether travel times and address lookup are set up (ORS_API_KEY). */
export function travelTimesEnabled(): boolean {
	return Boolean(ORS_API_KEY);
}

// ---------------------------------------------------------------------------
// Address lookup
// ---------------------------------------------------------------------------

export type GeocodeResult =
	| { ok: true; lat: number; lng: number; label: string }
	| { ok: false; reason: 'not_found' | 'unavailable' };

/** Looks up a Swedish address, preferring results near `near` (an area's center). */
export async function geocodeAddress(
	text: string,
	near: AreaCenter | null,
	fetcher: Fetch = fetch
): Promise<GeocodeResult> {
	if (!ORS_API_KEY) return { ok: false, reason: 'unavailable' };
	const params = new URLSearchParams({ text, 'boundary.country': 'SE', size: '1' });
	if (near) {
		params.set('focus.point.lat', String(near.lat));
		params.set('focus.point.lon', String(near.lng));
	}
	try {
		const response = await fetcher(`${ORS_GEOCODE_URL}?${params}`, {
			headers: { authorization: ORS_API_KEY, accept: 'application/json', 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(10_000)
		});
		// Counted against the free plan's daily quota on the admin overview.
		await recordApiUsage(createAdminClient(), 'ors_geocode');
		if (!response.ok) {
			console.error(`Address lookup failed: HTTP ${response.status}`);
			return { ok: false, reason: 'unavailable' };
		}
		const body = (await response.json()) as {
			features?: {
				geometry?: { coordinates?: [number, number] };
				properties?: { label?: string };
			}[];
		};
		const feature = body.features?.[0];
		const [lng, lat] = feature?.geometry?.coordinates ?? [];
		if (typeof lat !== 'number' || typeof lng !== 'number')
			return { ok: false, reason: 'not_found' };
		return { ok: true, lat, lng, label: (feature?.properties?.label ?? text).slice(0, 300) };
	} catch (err) {
		console.error('Address lookup failed', err instanceof Error ? err.message : err);
		return { ok: false, reason: 'unavailable' };
	}
}

/**
 * Looks up one home's street address (spec 5) for `lookUpAddress()`: the
 * geocoder's candidates, or null when it could not be asked, with why.
 */
export async function searchHomeAddress(
	text: string,
	near: { lat: number; lng: number } | null,
	{ deadline, fetcher = fetch }: { deadline?: number; fetcher?: Fetch } = {}
): Promise<{ candidates: AddressCandidate[] | null; error?: string }> {
	if (!ORS_API_KEY) return { candidates: null, error: 'ORS_API_KEY is not set' };
	try {
		const response = await fetcher(`${ORS_GEOCODE_URL}?${addressParams(text, near)}`, {
			headers: { authorization: ORS_API_KEY, accept: 'application/json', 'user-agent': USER_AGENT },
			signal: timeLimit(10_000, deadline)
		});
		await recordApiUsage(createAdminClient(), 'ors_geocode');
		// The text itself was refused: nothing to find, and no reason to stop.
		if (response.status === 400) return { candidates: [] };
		if (!response.ok) {
			return { candidates: null, error: `OpenRouteService answered HTTP ${response.status}` };
		}
		return { candidates: readCandidates(await response.json()) };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { candidates: null, error: `Address lookup: ${message}` };
	}
}

// ---------------------------------------------------------------------------
// Default places
// ---------------------------------------------------------------------------

export type DefaultPlacesResult = { areas: number; places: number; errors: string[] };

/**
 * Looks up default places for search areas that have none yet, or whose
 * center moved (`places_fetched_at` is null): for one household, or for any.
 * A place found again keeps whether the household hid it; places no longer
 * found are removed. At most `limit` areas per call, as Overpass asks.
 */
export async function refreshDefaultPlaces(
	admin: Admin,
	options: { householdId?: string; limit?: number; deadline?: number; fetcher?: Fetch } = {}
): Promise<DefaultPlacesResult> {
	const { householdId, limit = 3, deadline, fetcher = fetch } = options;
	let query = admin
		.from('search_area')
		.select('id, household_id, name, center_lat, center_lng')
		.is('places_fetched_at', null)
		.order('created_at')
		.limit(limit);
	if (householdId) query = query.eq('household_id', householdId);
	const { data: areas, error } = await query;
	if (error) throw new Error(`Loading areas for places failed: ${error.message}`);

	const result: DefaultPlacesResult = { areas: 0, places: 0, errors: [] };
	for (const area of areas ?? []) {
		// Too little time left for a lookup: the next run takes it.
		if (deadline !== undefined && deadline - Date.now() < 5_000) break;
		const center = { lat: area.center_lat, lng: area.center_lng };
		let elements: OverpassElement[];
		try {
			elements = await queryOverpass(overpassQuery(center), { deadline, fetcher });
		} catch (err) {
			// Tried again next hour; the town centre needs no lookup, so it is saved now.
			const message = err instanceof Error ? err.message : String(err);
			result.errors.push(`${area.id}: ${message}`);
			elements = [];
		}
		const places = chooseDefaultPlaces(elements, center, area.name);
		const failed = result.errors.some((e) => e.startsWith(area.id));

		const { error: saveError } = await admin.from('place').upsert(
			places.map((place) => ({
				household_id: area.household_id,
				search_area_id: area.id,
				is_default: true,
				osm_id: place.osmId,
				name: place.name,
				category: place.category,
				lat: place.lat,
				lng: place.lng
			})),
			{ onConflict: 'search_area_id,osm_id' }
		);
		if (saveError) {
			result.errors.push(`${area.id}: ${saveError.message}`);
			continue;
		}
		if (failed) continue;

		// Places no longer found (the center moved, or a store closed) go.
		const keep = places.map((place) => place.osmId);
		const { error: pruneError } = await admin
			.from('place')
			.delete()
			.eq('search_area_id', area.id)
			.eq('is_default', true)
			.not('osm_id', 'in', `(${keep.map((id) => `"${id}"`).join(',')})`);
		if (pruneError) result.errors.push(`${area.id}: ${pruneError.message}`);

		const { error: stampError } = await admin
			.from('search_area')
			.update({ places_fetched_at: new Date().toISOString() })
			.eq('id', area.id);
		if (stampError) result.errors.push(`${area.id}: ${stampError.message}`);

		result.areas += 1;
		result.places += places.length;
	}
	for (const message of result.errors) console.error(`Default places: ${message}`);
	return result;
}

// ---------------------------------------------------------------------------
// Travel times
// ---------------------------------------------------------------------------

export type TravelTimesResult = {
	requests: number;
	saved: number;
	/** Listings × modes still missing when the run stopped. */
	left: number;
	error?: string;
};

type MatrixAnswer = { durations?: (number | null)[][]; distances?: (number | null)[][] };

async function requestMatrix(
	mode: MatrixMode,
	sources: { lat: number; lng: number }[],
	destinations: { lat: number; lng: number }[],
	fetcher: Fetch,
	deadline?: number
): Promise<MatrixAnswer> {
	const locations = [...sources, ...destinations].map((point) => [point.lng, point.lat]);
	const response = await fetcher(`${ORS_MATRIX_URL}/${ORS_PROFILES[mode]}`, {
		method: 'POST',
		headers: {
			authorization: ORS_API_KEY!,
			'content-type': 'application/json',
			accept: 'application/json',
			'user-agent': USER_AGENT
		},
		body: JSON.stringify({
			locations,
			sources: sources.map((_, i) => i),
			destinations: destinations.map((_, i) => sources.length + i),
			metrics: ['duration', 'distance'],
			units: 'm'
		}),
		signal: timeLimit(20_000, deadline)
	});
	if (!response.ok) {
		const text = (await response.text().catch(() => '')).slice(0, 200);
		throw new Error(`OpenRouteService answered HTTP ${response.status} ${text}`.trim());
	}
	return (await response.json()) as MatrixAnswer;
}

/**
 * Computes the travel times that are missing: for one listing, one household
 * or every household. Each household and mode is one or a few matrix
 * requests (every pending listing to every visible place). Stops after
 * `maxRequests` requests or at `deadline`, and on the first error, so a
 * quota or key problem does not repeat; what is left is done next time.
 */
export async function computeTravelTimes(
	admin: Admin,
	options: TravelTimesOptions = {}
): Promise<TravelTimesResult> {
	const result: TravelTimesResult = { requests: 0, saved: 0, left: 0 };
	try {
		return await computeMissingTimes(admin, options, result);
	} finally {
		// Every matrix request counts against the free plan's daily quota (issue #123).
		await recordApiUsage(admin, 'ors_matrix', result.requests);
	}
}

type TravelTimesOptions = {
	householdId?: string;
	listingId?: string;
	maxRequests?: number;
	deadline?: number;
	fetcher?: Fetch;
};

async function computeMissingTimes(
	admin: Admin,
	options: TravelTimesOptions,
	result: TravelTimesResult
): Promise<TravelTimesResult> {
	const { householdId, listingId, maxRequests = 30, deadline, fetcher = fetch } = options;
	if (!ORS_API_KEY) return result;

	const { data: pending, error } = await admin.rpc('pending_commute_times', {
		p_household: householdId ?? null,
		p_listing: listingId ?? null,
		p_limit: 3000
	});
	if (error) throw new Error(`Loading pending travel times failed: ${error.message}`);
	if (!pending || pending.length === 0) return result;
	result.left = pending.length;

	const households = [...new Set(pending.map((row) => row.household_id))];
	const { data: places, error: placesError } = await admin
		.from('place')
		.select('id, household_id, lat, lng')
		.in('household_id', households)
		.eq('hidden', false);
	if (placesError) throw new Error(`Loading places failed: ${placesError.message}`);

	// One group per household and mode.
	const groups = new Map<string, typeof pending>();
	for (const row of pending) {
		const key = `${row.household_id}|${row.mode}`;
		groups.set(key, [...(groups.get(key) ?? []), row]);
	}

	for (const [key, rows] of groups) {
		const [household, mode] = key.split('|') as [string, MatrixMode];
		const destinations = (places ?? []).filter((place) => place.household_id === household);
		for (const chunk of matrixChunks(rows, destinations.length)) {
			if (
				result.requests >= maxRequests ||
				(deadline !== undefined && deadline - Date.now() < 2_000)
			) {
				return result;
			}
			result.requests += 1;
			let answer: MatrixAnswer;
			try {
				answer = await requestMatrix(mode, chunk, destinations, fetcher, deadline);
			} catch (err) {
				result.error = err instanceof Error ? err.message : String(err);
				console.error('Travel times failed', result.error);
				return result;
			}
			const computedAt = new Date().toISOString();
			const times = chunk.flatMap((source, i) =>
				destinations.map((place, j) => {
					const distance = answer.distances?.[i]?.[j];
					return {
						listing_id: source.listing_id,
						place_id: place.id,
						mode,
						minutes: toMinutes(answer.durations?.[i]?.[j]),
						distance_m:
							typeof distance === 'number' && Number.isFinite(distance)
								? Math.round(distance)
								: null,
						computed_at: computedAt
					};
				})
			);
			const { error: saveError } = await admin
				.from('commute_time')
				.upsert(times, { onConflict: 'listing_id,place_id,mode' });
			if (saveError) {
				result.error = `Saving travel times failed: ${saveError.message}`;
				console.error(result.error);
				return result;
			}
			result.saved += times.length;
			result.left -= chunk.length;
		}
	}
	return result;
}

// ---------------------------------------------------------------------------
// One listing's travel times
// ---------------------------------------------------------------------------

export type ListingTravel = {
	/** Whether travel times are set up at all (ORS_API_KEY). */
	enabled: boolean;
	/** Whether bus and train times are set up (RESROBOT_API_KEY). */
	transitEnabled: boolean;
	/** Some bus and train times are missing, and the month's calls are used up. */
	transitPaused: boolean;
	hasPosition: boolean;
	rows: TravelRow[];
};

/**
 * The travel times from one listing to the household's visible places. The
 * member's client reads them (RLS); any that are missing are computed first,
 * with the secret key, so a listing's own page always has them. Bus and
 * train times come one place at a time, so a few may be left for later.
 * With `compute: false` it only reads what is there.
 */
export async function loadListingTravel(
	supabase: SupabaseClient<Database>,
	listing: { id: string; lat: number | null; lng: number | null },
	{ compute = true, known }: { compute?: boolean; known?: TravelRow[] } = {}
): Promise<ListingTravel> {
	const enabled = travelTimesEnabled();
	const hasPosition = listing.lat !== null && listing.lng !== null;

	const read = async () => {
		const [places, times] = await Promise.all([
			supabase
				.from('place')
				.select('id, name, category, lat, lng, is_default, search_area_id, arrive_by')
				.eq('hidden', false),
			supabase
				.from('commute_time')
				.select('place_id, mode, minutes, changes, departures')
				.eq('listing_id', listing.id)
		]);
		if (places.error) console.error('Loading places failed', places.error.message);
		if (times.error) console.error('Loading travel times failed', times.error.message);
		return travelRows(places.data ?? [], times.data ?? []);
	};

	const answer = async (rows: TravelRow[]): Promise<ListingTravel> => ({
		enabled,
		transitEnabled: transitEnabled(),
		transitPaused:
			compute &&
			hasPosition &&
			transitEnabled() &&
			transitPending(rows) &&
			(await transitQuotaUsedUp(createAdminClient())),
		hasPosition,
		rows
	});

	let rows = known ?? (await read());
	if (!compute || !hasPosition || rows.length === 0) return answer(rows);
	const options = { listingId: listing.id, deadline: Date.now() + 8_000 };
	const runs: Promise<{ saved: number }>[] = [];
	if (enabled && travelPending(rows)) {
		runs.push(computeTravelTimes(createAdminClient(), { ...options, maxRequests: 3 }));
	}
	if (transitEnabled() && transitPending(rows)) {
		runs.push(computeTransitTimes(createAdminClient(), options));
	}
	if (runs.length > 0) {
		const results = await Promise.allSettled(runs);
		for (const result of results) {
			if (result.status === 'rejected')
				console.error(
					'Travel times failed',
					result.reason instanceof Error ? result.reason.message : result.reason
				);
		}
		if (results.some((result) => result.status === 'fulfilled' && result.value.saved > 0))
			rows = await read();
	}
	return answer(rows);
}

// ---------------------------------------------------------------------------
// The commute factor's travel times
// ---------------------------------------------------------------------------

/** How many places the member's commute counts; 0 when they can't be read. */
async function countCommutePlaces(
	supabase: SupabaseClient<Database>,
	prefs: Parameters<typeof commutePlaces>[1],
	member?: string
): Promise<number> {
	let query = supabase.from('place').select('id, is_default').eq('hidden', false);
	if (member) {
		const { data: profile } = await supabase
			.from('profile')
			.select('household_id')
			.eq('id', member)
			.maybeSingle();
		if (!profile?.household_id) return 0;
		query = query.eq('household_id', profile.household_id);
	}
	const { data, error } = await query;
	if (error) {
		console.error('Counting commute places failed', error.message);
		return 0;
	}
	return commutePlaces(data, prefs).length;
}

/**
 * Minutes from each listing to the member's commute places by their mode
 * (spec 6, 7.8), by listing id; undefined for a place whose time is still
 * being looked up, so the score can say so. With the member's client RLS keeps
 * it to their household; the admin client passes the listings of one household
 * and that `member`.
 */
export async function loadCommute(
	supabase: SupabaseClient<Database>,
	prefs: Pick<
		Database['public']['Tables']['user_preferences']['Row'],
		'commute_mode' | 'commute_place_ids'
	>,
	listingIds?: string[],
	member?: string
): Promise<Record<string, (number | null | undefined)[]>> {
	const [{ data, error }, count] = await Promise.all([
		supabase.rpc('commute_minutes', {
			p_mode: prefs.commute_mode,
			p_places: prefs.commute_place_ids,
			p_listings: listingIds ?? null
		}),
		countCommutePlaces(supabase, prefs, member)
	]);
	// The score just treats the commute as unknown without them.
	if (error) {
		console.error('Loading commute times failed', error.message);
		return {};
	}
	return Object.fromEntries(
		data.map((row) => {
			const minutes: (number | null | undefined)[] = row.minutes.map((m) =>
				m === null ? null : Number(m)
			);
			while (minutes.length < count) minutes.push(undefined);
			return [row.listing_id, minutes];
		})
	);
}
