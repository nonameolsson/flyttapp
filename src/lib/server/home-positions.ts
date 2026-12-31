import type { SupabaseClient } from '@supabase/supabase-js';
import { lookUpAddress, parseAddress, townOfArea, type Position } from '#lib/geocode.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { searchHomeAddress, travelTimesEnabled } from './places.ts';

/**
 * Positions for fetched homes whose source gives none (spec 5, issue #260):
 * the addresses the database says are unknown are looked up and saved there,
 * also when nothing is found, so each is asked for once for all households.
 */

/**
 * Geocoder calls a run. The free plan has 1,000 a day, which members adding
 * places share.
 */
export const LOOKUPS_PER_RUN = 20;

export type HomePositionsResult = {
	/** Geocoder calls made. */
	lookups: number;
	/** Addresses found and not found. */
	found: number;
	notFound: number;
	/** Listings that got a position. */
	homes: number;
	error?: string;
};

/**
 * Looks up at most `limit` calls' worth of addresses, newest homes first,
 * until `deadline`. Stops at the first error: what the service could not
 * answer is not saved, and is asked for next run.
 */
export async function findHomePositions(
	admin: SupabaseClient<Database>,
	options: { deadline?: number; limit?: number; fetcher?: typeof fetch } = {}
): Promise<HomePositionsResult> {
	const { deadline, limit = LOOKUPS_PER_RUN, fetcher } = options;
	const result: HomePositionsResult = { lookups: 0, found: 0, notFound: 0, homes: 0 };
	if (!travelTimesEnabled()) return result;

	const { data: pending, error } = await admin.rpc('pending_geocodes', { p_limit: limit });
	if (error) throw new Error(`Loading addresses to look up failed: ${error.message}`);

	const save = async (row: { address_key: string; town_key: string }, position?: Position) => {
		const { data, error: saveError } = await admin.rpc('save_geocoded_address', {
			p_address_key: row.address_key,
			p_town_key: row.town_key,
			p_lat: position?.lat ?? null,
			p_lng: position?.lng ?? null
		});
		if (saveError) throw new Error(`Saving a position failed: ${saveError.message}`);
		if (position) result.found += 1;
		else result.notFound += 1;
		result.homes += data ?? 0;
	};

	for (const row of pending ?? []) {
		const parsed = parseAddress(row.address);
		if (!parsed) {
			await save(row);
			continue;
		}
		if (result.lookups >= limit) break;
		if (deadline !== undefined && deadline - Date.now() < 2_000) break;

		const home = {
			...parsed,
			town: parsed.town ?? townOfArea(row.area),
			municipality: row.municipality
		};
		const near =
			row.town_lat !== null && row.town_lng !== null
				? { lat: row.town_lat, lng: row.town_lng }
				: null;
		let failure: string | undefined;
		const outcome = await lookUpAddress(home, async (text) => {
			// The second try of an address counts too.
			if (result.lookups >= limit) return null;
			result.lookups += 1;
			const answer = await searchHomeAddress(text, near, { deadline, fetcher });
			failure = answer.error;
			return answer.candidates;
		});

		if (outcome.ok) await save(row, outcome.position);
		else if (outcome.reason === 'not_found') await save(row);
		else {
			if (failure) {
				result.error = failure;
				console.error('Address lookup failed', failure);
			}
			break;
		}
	}
	return result;
}
