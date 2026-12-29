import type { SupabaseClient } from '@supabase/supabase-js';
import type {
	Database,
	FetchedSourceName,
	Json,
	ScrapeRunSkipped
} from '#lib/supabase/database.types.ts';
import { balder } from './balder.ts';
import { boio } from './boio.ts';
import { bostadsformedlingen } from './bostadsformedlingen.ts';
import { hkm } from './hkm.ts';
import { mkbFastighet } from './mkb-fastighet.ts';
import { qasa } from './qasa.ts';
import { sollentunahem, sveafastigheter, telgeBostader } from './rental-object-landlords.ts';
import type { SearchArea } from '#lib/area.ts';
import { hasAdapter } from '#lib/landlords.ts';
import { simrishamnsBostader } from './simrishamns-bostader.ts';
import { stangastaden } from './stangastaden.ts';
import { stenaFastigheter } from './stena-fastigheter.ts';
import { thuleFastigheter } from './thule-fastigheter.ts';
import {
	SourceBusy,
	type NormalizedListing,
	type SourceAdapter,
	type SourceArea
} from './types.ts';
import { vacancyPageAdapter } from './vacancy-page.ts';

/**
 * Every source adapter, run in this order (spec 5). Landlord adapters are also
 * listed in `LANDLORD_ADAPTERS` (`#lib/landlords.ts`) and named by the
 * landlord's id in the `landlord` table. Order matters for duplicates: a home found by an
 * earlier source keeps that source's details, and later sources only fill gaps.
 */
export const ADAPTERS: SourceAdapter[] = [
	qasa,
	simrishamnsBostader,
	mkbFastighet,
	hkm,
	stangastaden,
	stenaFastigheter,
	thuleFastigheter,
	telgeBostader,
	sollentunahem,
	sveafastigheter,
	balder,
	bostadsformedlingen,
	boio
];

/**
 * Every adapter plus one for each catalog landlord whose vacancy page an
 * admin stored (and that has no adapter of its own). Those run last, so
 * structured sources fill in a home first.
 */
export async function loadAdapters(admin: SupabaseClient<Database>): Promise<SourceAdapter[]> {
	const { data, error } = await admin
		.from('landlord')
		.select('id, name, municipality, website, vacancy_url')
		.not('vacancy_url', 'is', null);
	if (error) {
		// Before the vacancy page migration is applied the column is missing.
		console.error('Loading vacancy pages failed', error.message);
		return ADAPTERS;
	}
	const pages = data
		.filter((landlord) => landlord.vacancy_url && !hasAdapter(landlord.id))
		.map((landlord) => vacancyPageAdapter({ ...landlord, vacancy_url: landlord.vacancy_url }));
	return [...ADAPTERS, ...pages];
}

export type SourceResult = {
	source: FetchedSourceName;
	found: number;
	new: number;
	error: string | null;
	/**
	 * The keys whose fetch failed, when the failure was one key's own; the
	 * run's other keys were saved. Unset when the whole run failed.
	 */
	failedKeys?: string[];
	/**
	 * Why the run was skipped (the source asked to slow down, or an admin's
	 * reason for pausing it); nothing was changed.
	 */
	skipped?: string;
	/** Set when the run was skipped because an admin paused the source (issue #120). */
	paused?: true;
};

/**
 * The sources an admin paused, with their reasons (issue #120). None when
 * the read fails, for example before the migration is applied, so a broken
 * read never stops the fetch.
 */
export async function loadPausedSources(
	admin: SupabaseClient<Database>
): Promise<Map<string, string | null>> {
	const { data, error } = await admin.from('source_pause').select('source, reason');
	if (error) {
		console.error('Loading paused sources failed', error.message);
		return new Map();
	}
	return new Map(data.map((row) => [row.source, row.reason]));
}

/** A household and the search areas it fetches for (spec 7.10). */
export type HouseholdAreas = { id: string; areas: SourceArea[] };

/** The sources whose key is an area's municipality (`municipalityKey()`). */
const BY_MUNICIPALITY: readonly string[] = [
	stenaFastigheter.name,
	sveafastigheter.name,
	balder.name,
	bostadsformedlingen.name
];

/** The municipality of each of these towns, by the town's id. */
async function loadMunicipalities(
	client: SupabaseClient<Database>,
	townIds: (number | null | undefined)[]
): Promise<Map<number, string>> {
	const ids = [...new Set(townIds.filter((id) => typeof id === 'number'))];
	if (ids.length === 0) return new Map();
	const { data, error } = await client.from('town').select('id, municipality').in('id', ids);
	if (error) throw new Error(`Loading towns failed: ${error.message}`);
	return new Map(data.map((town) => [town.id, town.municipality]));
}

/**
 * A member's own areas with their municipalities, for `sourceKeys()`: asked
 * for only when an area uses a source keyed by municipality. A failed
 * read leaves them out, which costs that source's health note, not the page.
 */
export async function withMunicipalities(
	client: SupabaseClient<Database>,
	areas: SearchArea[]
): Promise<(SearchArea & SourceArea)[]> {
	if (!areas.some((area) => BY_MUNICIPALITY.some((id) => area.landlords.includes(id))))
		return areas;
	try {
		const municipalities = await loadMunicipalities(
			client,
			areas.map((area) => area.townId)
		);
		return areas.map((area) => ({
			...area,
			municipality: area.townId ? municipalities.get(area.townId) : null
		}));
	} catch (err) {
		console.error('Loading the areas’ municipalities failed', err);
		return areas;
	}
}

/** Every household (or only the given one) with its search areas, read with the secret key. */
export async function loadHouseholdAreas(
	admin: SupabaseClient<Database>,
	householdId?: string
): Promise<HouseholdAreas[]> {
	let householdQuery = admin.from('household').select('id');
	let areaQuery = admin
		.from('search_area')
		.select('household_id, name, qasa_area, landlords, town_id');
	if (householdId) {
		householdQuery = householdQuery.eq('id', householdId);
		areaQuery = areaQuery.eq('household_id', householdId);
	}
	const [households, areas] = await Promise.all([householdQuery, areaQuery]);
	if (households.error) throw new Error(`Loading households failed: ${households.error.message}`);
	if (areas.error) throw new Error(`Loading search areas failed: ${areas.error.message}`);

	// Without the towns a source keyed by municipality would lose its homes, so
	// a failed read stops the run like the others.
	const municipalities = await loadMunicipalities(
		admin,
		areas.data.map((area) => area.town_id)
	);

	return households.data.map(({ id }) => ({
		id,
		areas: areas.data
			.filter((area) => area.household_id === id)
			.map((area) => ({
				name: area.name,
				qasaArea: area.qasa_area,
				landlords: area.landlords,
				municipality: area.town_id === null ? null : (municipalities.get(area.town_id) ?? null)
			}))
	}));
}

/** The raw record of every listing saved from a source, by its external id. */
async function loadSaved(
	admin: SupabaseClient<Database>,
	adapter: SourceAdapter
): Promise<Map<string, Json>> {
	const { data, error } = await admin
		.from('listing_source')
		.select('external_id, raw_payload')
		.eq('source', adapter.name)
		.limit(5000);
	if (error) throw new Error(`Loading saved listings failed: ${error.message}`);
	return new Map(
		data.filter((row) => row.raw_payload !== null).map((row) => [row.external_id, row.raw_payload])
	);
}

/**
 * The listings each key of a source returned at its last fetch, if that was
 * within `minutes`, from `source_fetch`.
 */
async function loadRecentFetches(
	admin: SupabaseClient<Database>,
	adapter: SourceAdapter,
	keys: string[],
	minutes: number
): Promise<Map<string, NormalizedListing[]>> {
	const since = new Date(Date.now() - minutes * 60_000).toISOString();
	const { data, error } = await admin
		.from('source_fetch')
		.select('key, listings')
		.eq('source', adapter.name)
		.in('key', keys)
		.gte('fetched_at', since);
	if (error) throw new Error(`Loading recent fetches failed: ${error.message}`);
	return new Map(data.map((row) => [row.key, row.listings as unknown as NormalizedListing[]]));
}

/** Keeps what a key returned, for a later area refresh to reuse. */
async function storeFetch(
	admin: SupabaseClient<Database>,
	adapter: SourceAdapter,
	key: string,
	listings: NormalizedListing[]
): Promise<void> {
	const { error } = await admin.from('source_fetch').upsert({
		source: adapter.name,
		key,
		fetched_at: new Date().toISOString(),
		listings: listings as unknown as Json
	});
	// Only a later refresh needs it: before its migration the table is missing.
	if (error) console.error(`Keeping the ${adapter.name} fetch failed`, error.message);
}

/** One failure's message as it is; several prefixed by their keys. */
function failureMessage(failures: Map<string, string>, keyCount: number): string {
	if (keyCount === 1) return [...failures.values()][0];
	return [...failures].map(([key, message]) => `${key}: ${message}`).join('; ');
}

function keysFor(adapter: SourceAdapter, areas: SourceArea[]): string[] {
	return [...new Set(areas.map((area) => adapter.keyFor(area)).filter((key) => key !== null))];
}

/**
 * The sources the next hourly fetch will ask: those that some household's
 * search areas use (a source no area uses is skipped and not logged).
 */
export function sourcesInUse(adapters: SourceAdapter[], households: HouseholdAreas[]): string[] {
	return adapters
		.filter((adapter) => households.some((household) => keysFor(adapter, household.areas).length))
		.map((adapter) => adapter.name);
}

/**
 * Runs every source once and saves the results. Each source is fetched once
 * per distinct key (for Qasa, per area id), and each household receives only
 * the listings for its own areas; a household that no longer covers a source
 * gets an empty run, so its listings from there are marked removed.
 *
 * One failing source does not stop the others, and one failing key of a
 * source does not stop its other keys: the households that use the failed
 * key are left as they were, the rest are saved. Each source that some
 * household uses is logged in `scrape_run` for the source health status,
 * unless `log` is false (a run for one household's changed areas, whose
 * counts would not describe the source).
 *
 * A source an admin paused is not asked at all: its run is reported (and
 * logged) as skipped, and its listings are left as they are. `paused` is
 * read from `source_pause` unless given.
 *
 * With `store`, what each key returned is kept in `source_fetch`. With
 * `reuseMinutes`, a key kept within that many minutes is taken from there
 * instead of being fetched again, so a run for changed areas only asks the
 * sources about keys that are new.
 */
export async function runSources(
	admin: SupabaseClient<Database>,
	fetcher: typeof fetch = fetch,
	adapters: SourceAdapter[] = ADAPTERS,
	households?: HouseholdAreas[],
	{
		log = true,
		store = false,
		reuseMinutes,
		paused
	}: {
		log?: boolean;
		store?: boolean;
		reuseMinutes?: number;
		paused?: Map<string, string | null>;
	} = {}
): Promise<SourceResult[]> {
	const targets = households ?? (await loadHouseholdAreas(admin));
	const pausedSources = paused ?? (await loadPausedSources(admin));
	const results: SourceResult[] = [];

	for (const adapter of adapters) {
		const keysByHousehold = targets.map((household) => ({
			id: household.id,
			keys: keysFor(adapter, household.areas)
		}));
		const allKeys = [...new Set(keysByHousehold.flatMap((household) => household.keys))];

		const startedAt = new Date().toISOString();
		const failures = new Map<string, string>();
		let result: SourceResult;
		if (pausedSources.has(adapter.name)) {
			const reason = pausedSources.get(adapter.name) ?? '';
			result = {
				source: adapter.name,
				found: 0,
				new: 0,
				error: null,
				skipped: reason,
				paused: true
			};
		} else {
			try {
				const byKey =
					reuseMinutes && allKeys.length > 0
						? await loadRecentFetches(admin, adapter, allKeys, reuseMinutes)
						: new Map<string, NormalizedListing[]>();
				const toFetch = allKeys.filter((key) => !byKey.has(key));
				const saved =
					adapter.reusesSaved && toFetch.length > 0 ? await loadSaved(admin, adapter) : undefined;
				for (const key of toFetch) {
					let listings: NormalizedListing[];
					try {
						listings = await adapter.fetchListings(key, fetcher, saved);
					} catch (err) {
						// A busy source stops the whole run; any other failure only this key.
						if (err instanceof SourceBusy) throw err;
						failures.set(key, err instanceof Error ? err.message : String(err));
						continue;
					}
					byKey.set(key, listings);
					if (store) await storeFetch(admin, adapter, key, listings);
				}

				const found = new Set<string>();
				let added = 0;
				for (const household of keysByHousehold) {
					// A household with a failed key keeps what it has, so nothing is
					// marked removed because one of its areas could not be read.
					if (household.keys.some((key) => failures.has(key))) continue;
					const byId = new Map<string, NormalizedListing>();
					for (const key of household.keys) {
						for (const listing of byKey.get(key) ?? []) byId.set(listing.external_id, listing);
					}
					for (const id of byId.keys()) found.add(id);

					const { data, error } = await admin.rpc('ingest_listings', {
						p_source: adapter.name,
						p_listings: [...byId.values()] as unknown as Json,
						p_household: household.id
					});
					if (error) throw new Error(`Saving failed: ${error.message}`);
					added = Math.max(added, data.new);
				}
				result =
					failures.size > 0
						? {
								source: adapter.name,
								found: found.size,
								new: added,
								error: failureMessage(failures, allKeys.length).slice(0, 1000),
								failedKeys: [...failures.keys()]
							}
						: { source: adapter.name, found: found.size, new: added, error: null };
			} catch (err) {
				const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
				result =
					err instanceof SourceBusy
						? { source: adapter.name, found: 0, new: 0, error: null, skipped: message }
						: { source: adapter.name, found: 0, new: 0, error: message };
			}
		}
		if (result.paused) console.info(`Skipped ${adapter.name}: paused by an admin`);
		else if (result.skipped) console.warn(`Skipped ${adapter.name} this hour: ${result.skipped}`);

		// A source no household uses is not reported.
		if (allKeys.length === 0 && !result.error) continue;
		const skipped: ScrapeRunSkipped | null = result.paused
			? 'paused'
			: result.skipped !== undefined
				? 'busy'
				: null;
		results.push(result);
		if (!log) continue;

		const { error: logError } = await admin.from('scrape_run').insert({
			source: adapter.name,
			started_at: startedAt,
			finished_at: new Date().toISOString(),
			// A skipped run is logged without counts, and not as a failure.
			found: result.error || skipped ? null : result.found,
			new: result.error || skipped ? null : result.new,
			errors: result.error,
			skipped,
			// Which households a failure concerns, for their feed (#59).
			keys: allKeys,
			failed_keys: result.failedKeys ?? null
		});
		if (logError) console.error('Logging the fetch run failed', logError);
	}

	return results;
}
