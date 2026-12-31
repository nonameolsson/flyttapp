import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import {
	areaProfile,
	cellCenter,
	chooseFeatures,
	surroundingsQuery,
	type AreaProfile,
	type Cell,
	type GeomElement,
	type MapFeature
} from '#lib/surroundings.ts';
import { queryOverpass } from './overpass.ts';
import { createAdminClient } from './supabase.ts';

/**
 * Looks up what is around homes (spec 7.18) with Overpass and saves it in
 * `surroundings`, one row per place of about 100 m. Only the rounded
 * position is sent.
 */

type Admin = SupabaseClient<Database>;
type LookupOptions = { deadline?: number; fetcher?: typeof fetch };

/** Overpass asks for few requests: this many places per hourly run. */
const PLACES_PER_RUN = 5;
/** A listing's page asks again for a place that failed only after this long. */
const PAGE_RETRY_MS = 15 * 60_000;
/** The page shows the rest meanwhile. A slow server's answer takes 5 to 10 seconds. */
const PAGE_LOOKUP_MS = 20_000;

async function lookUp(admin: Admin, cell: Cell, options: LookupOptions): Promise<MapFeature[]> {
	// Noted before asking, so a lookup that fails or hangs is not repeated at once.
	const { error: claimError } = await admin
		.from('surroundings')
		.upsert({ ...cell, attempted_at: new Date().toISOString() });
	if (claimError) throw new Error(`Saving surroundings failed: ${claimError.message}`);

	const center = cellCenter(cell);
	const elements = await queryOverpass<GeomElement>(surroundingsQuery(center), options);
	const features = chooseFeatures(elements, center);
	const { error } = await admin
		.from('surroundings')
		.upsert({ ...cell, features, fetched_at: new Date().toISOString() });
	if (error) throw new Error(`Saving surroundings failed: ${error.message}`);
	return features;
}

export type SurroundingsRunResult = { saved: number; error?: string };

/**
 * Looks up places that are missing or older than 90 days, a few at a time.
 * Stops at the first error, so a busy server is left alone until next hour.
 */
export async function refreshSurroundings(
	admin: Admin,
	options: LookupOptions & { limit?: number } = {}
): Promise<SurroundingsRunResult> {
	const { limit = PLACES_PER_RUN, deadline } = options;
	const { data: cells, error } = await admin.rpc('pending_surroundings', { p_limit: limit });
	if (error) throw new Error(`Loading pending surroundings failed: ${error.message}`);
	const result: SurroundingsRunResult = { saved: 0 };
	for (const cell of cells ?? []) {
		// Too little time left for a lookup: the next run takes it.
		if (deadline !== undefined && deadline - Date.now() < 5_000) break;
		try {
			await lookUp(admin, cell, options);
			result.saved += 1;
		} catch (err) {
			result.error = err instanceof Error ? err.message : String(err);
			console.error('Surroundings failed', result.error);
			break;
		}
	}
	return result;
}

export class NotLookedUp extends Error {}

/**
 * What is around one listing, for its page; looked up now when the hourly
 * run has not come to it. Null when the map data could not be had, which the
 * page says; it never fails the page. With `compute: false` nothing is looked
 * up, and it rejects with `NotLookedUp` when a lookup is due.
 */
export async function loadSurroundings(
	supabase: Admin,
	listing: { id: string; lat: number | null; lng: number | null },
	{ fetcher = fetch, compute = true }: { fetcher?: typeof fetch; compute?: boolean } = {}
): Promise<AreaProfile | null> {
	if (listing.lat === null || listing.lng === null) return null;
	const home = { lat: listing.lat, lng: listing.lng };
	try {
		const { data, error } = await supabase.rpc('listing_surroundings', { p_listing: listing.id });
		if (error) throw new Error(`Loading surroundings failed: ${error.message}`);
		const saved = data?.[0];
		if (!saved) return null;
		if (saved.features) return areaProfile(saved.features, home);
		if (saved.attempted_at && Date.now() - Date.parse(saved.attempted_at) < PAGE_RETRY_MS)
			return null;
		if (!compute) throw new NotLookedUp();
		const features = await lookUp(
			createAdminClient(),
			{ cell_lat: saved.cell_lat, cell_lng: saved.cell_lng },
			{ deadline: Date.now() + PAGE_LOOKUP_MS, fetcher }
		);
		return areaProfile(features, home);
	} catch (err) {
		if (err instanceof NotLookedUp) throw err;
		console.error('Surroundings failed', err instanceof Error ? err.message : err);
		return null;
	}
}
