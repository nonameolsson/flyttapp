import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, FetchedSourceName, Json } from '#lib/supabase/database.types.ts';
import { SEARCH_AREAS, type SearchArea } from '#lib/area.ts';
import { qasa } from './qasa.ts';
import { simrishamnsBostader } from './simrishamns-bostader.ts';
import type { NormalizedListing, SourceAdapter } from './types.ts';

/** Every source adapter, run in this order (spec 5). */
export const ADAPTERS: SourceAdapter[] = [qasa, simrishamnsBostader];

export type SourceResult = {
	source: FetchedSourceName;
	found: number;
	new: number;
	error: string | null;
};

/** Fetches every area from one source, without duplicates. */
async function fetchAllAreas(
	adapter: SourceAdapter,
	areas: SearchArea[],
	fetcher: typeof fetch
): Promise<NormalizedListing[]> {
	const byId = new Map<string, NormalizedListing>();
	for (const area of areas) {
		for (const listing of await adapter.fetchListings(area, fetcher)) {
			byId.set(listing.external_id, listing);
		}
	}
	return [...byId.values()];
}

/**
 * Runs every source once and saves the results for every household. One
 * failing source does not stop the others; each run is logged in
 * `scrape_run` for the source health status.
 */
export async function runSources(
	admin: SupabaseClient<Database>,
	fetcher: typeof fetch = fetch,
	adapters: SourceAdapter[] = ADAPTERS,
	areas: SearchArea[] = SEARCH_AREAS
): Promise<SourceResult[]> {
	const results: SourceResult[] = [];

	for (const adapter of adapters) {
		const startedAt = new Date().toISOString();
		let result: SourceResult;
		try {
			const listings = await fetchAllAreas(adapter, areas, fetcher);
			const { data, error } = await admin.rpc('ingest_listings', {
				p_source: adapter.name,
				p_listings: listings as unknown as Json
			});
			if (error) throw new Error(`Saving failed: ${error.message}`);
			result = { source: adapter.name, found: data.found, new: data.new, error: null };
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			result = { source: adapter.name, found: 0, new: 0, error: message.slice(0, 1000) };
		}

		const { error: logError } = await admin.from('scrape_run').insert({
			source: adapter.name,
			started_at: startedAt,
			finished_at: new Date().toISOString(),
			found: result.error ? null : result.found,
			new: result.error ? null : result.new,
			errors: result.error
		});
		if (logError) console.error('Logging the fetch run failed', logError);

		results.push(result);
	}

	return results;
}
