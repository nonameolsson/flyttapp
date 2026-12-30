import type {
	ContractType,
	FetchedSourceName,
	Json,
	ListingType
} from '#lib/supabase/database.types.ts';
import type { SearchArea } from '#lib/area.ts';

/**
 * A listing in the common model (spec 8), as an adapter returns it. This is
 * the shape `public.ingest_listings()` expects for each array item.
 */
export type NormalizedListing = {
	external_id: string;
	url: string;
	posted_at: string | null;
	title: string | null;
	description: string | null;
	address: string | null;
	area: string | null;
	lat: number | null;
	lng: number | null;
	type: ListingType;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	utilities_sek: number | null;
	balcony: boolean | null;
	garden: boolean | null;
	build_year: number | null;
	renovation_year: number | null;
	available_from: string | null;
	available_to: string | null;
	closes_at: string | null;
	contract_type: ContractType;
	furnished: boolean | null;
	images: string[];
	/** The source's own record, kept for debugging and later re-mapping. */
	raw: Json;
};

/** The parts of a search area that decide what a source fetches. */
export type SourceArea = Pick<SearchArea, 'name' | 'qasaArea' | 'landlords'> & {
	/** The municipality of the town the area was picked from; unset when it was typed by hand. */
	municipality?: string | null;
};

/** The most photos kept of one home. */
export const MAX_PHOTOS = 20;

export type SourceAdapter = {
	name: FetchedSourceName;
	/**
	 * What to fetch for an area, or null when this source does not cover it.
	 * Areas with the same key share one fetch.
	 */
	keyFor: (area: SourceArea) => string | null;
	/**
	 * Fetches every current listing for a key. Throws when the source cannot be
	 * read, and throws SourceBusy when the source asks to slow down.
	 * `saved` holds the raw record of each listing already saved from this
	 * source, by external id, for adapters that set `reusesSaved`.
	 */
	fetchListings: (
		key: string,
		fetcher: typeof fetch,
		saved?: ReadonlyMap<string, Json>
	) => Promise<NormalizedListing[]>;
	/** True when the adapter reuses saved records to send fewer requests. */
	reusesSaved?: boolean;
	/**
	 * For a vacancy page: the fingerprint of the page's text from the last
	 * fetch (`pageFingerprint()`), or null when it was not read.
	 */
	fingerprint?: () => string | null;
	/**
	 * For a vacancy page: the text the fingerprint was made from (`pageText()`),
	 * kept to describe what changed (issue #160).
	 */
	pageText?: () => string | null;
};

/**
 * Thrown when a source answers "too many requests" (HTTP 429). The run is
 * skipped without marking anything removed, and tried again next hour.
 */
export class SourceBusy extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SourceBusy';
	}
}

/** keyFor for a local landlord: it runs once for every area that turned it on (spec 7.10). */
export function landlordKey(name: FetchedSourceName): SourceAdapter['keyFor'] {
	return (area) => (area.landlords.includes(name) ? name : null);
}

/**
 * keyFor for a source that covers many municipalities: it runs once for each
 * municipality with an area that turned it on. An area typed by hand has no
 * town, but its name may still be a municipality's.
 */
export function municipalityKey(name: FetchedSourceName): SourceAdapter['keyFor'] {
	return (area) =>
		area.landlords.includes(name)
			? (area.municipality ?? area.name).trim().toLowerCase() || null
			: null;
}

/**
 * How the app identifies itself to sources (spec 5: identify the client
 * honestly). Points to the public repository, not to any person.
 */
export const USER_AGENT =
	'Flyttapp/0.1 (private household rental search, hourly; +https://github.com/nonameolsson/flyttapp)';

/** A date (YYYY-MM-DD) from an ISO date-time, or null. */
export function isoDate(value: string | null | undefined): string | null {
	if (!value) return null;
	const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
	return match ? match[1] : null;
}

/** A finite number, or null. */
export function num(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Trimmed text, or null when empty or not a string. */
export function str(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed === '' ? null : trimmed;
}
