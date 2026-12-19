// Rules for the listing feed (spec 7.2) that don't depend on the page: which
// listings count as new, which stamp a coupon gets, and filters in the URL.
import type { ScoredListing } from '#lib/scoring.ts';
import type {
	ListingSourceName,
	ListingStatusName,
	ListingType
} from '#lib/supabase/database.types.ts';
import { STATUSES } from '#lib/listings/status.ts';

/**
 * Listings outside a hard filter (too expensive, too far away) are hidden
 * from the feed, but only while nobody has acted on them: a listing the
 * household saved or applied for must never drop out of sight.
 */
export function autoHidden(
	status: ListingStatusName,
	result: Pick<ScoredListing, 'hidden'>
): ScoredListing['hidden'] {
	return status === 'new' ? result.hidden : null;
}

export type Verdict = 'hidden_over_budget' | 'too_far' | 'over_budget' | 'strong_match';

/**
 * The one verdict stamp a coupon carries. A warning always wins, so a coupon
 * never says "strong match" and "too expensive" at once.
 */
export function verdict(
	result: Pick<ScoredListing, 'score' | 'hidden' | 'overBudget'>,
	alertThreshold: number
): Verdict | null {
	if (result.hidden === 'over_budget') return 'hidden_over_budget';
	if (result.hidden === 'too_far') return 'too_far';
	if (result.overBudget) return 'over_budget';
	if (result.score >= alertThreshold) return 'strong_match';
	return null;
}

/** How far back "new" reaches on the first visit from a device. */
const FIRST_VISIT_HOURS = 24;

/**
 * The moment after which a listing counts as new: the previous visit, or a
 * day back when this device has not opened the feed before.
 */
export function newSince(previousVisit: string | null, now: Date): string {
	if (previousVisit && !Number.isNaN(Date.parse(previousVisit))) return previousVisit;
	return new Date(now.getTime() - FIRST_VISIT_HOURS * 3600_000).toISOString();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Listing ids from an alert link (`/?new=id1,id2`); anything else is ignored. */
export function parseNewIds(value: string | null): Set<string> {
	if (!value) return new Set();
	return new Set(
		value
			.split(',')
			.map((id) => id.trim())
			.filter((id) => UUID.test(id))
			.slice(0, 50)
	);
}

export type FeedFilters = {
	source: '' | ListingSourceName;
	type: '' | ListingType;
	status: '' | ListingStatusName;
	showHidden: boolean;
	showNotInterested: boolean;
};

const SOURCES: readonly ListingSourceName[] = [
	'manual',
	'facebook',
	'qasa',
	'simrishamns_bostader',
	'mkb_fastighets_ab',
	'boio'
];
const TYPES: readonly ListingType[] = ['apartment', 'house', 'room', 'other'];

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): '' | T {
	return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

/** Filters kept in the URL, so they survive a reload and the way back from a listing. */
export function filtersFromUrl(params: Pick<URLSearchParams, 'get'>): FeedFilters {
	return {
		source: oneOf(params.get('source'), SOURCES),
		type: oneOf(params.get('type'), TYPES),
		status: oneOf(params.get('status'), STATUSES),
		showHidden: params.get('hidden') === '1',
		showNotInterested: params.get('not-interested') === '1'
	};
}

/** Writes the filters into a copy of the URL's query, keeping other parameters. */
export function filtersToUrl(
	params: Pick<URLSearchParams, 'toString'>,
	filters: FeedFilters
): URLSearchParams {
	const next = new URLSearchParams(params.toString());
	const set = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
	set('source', filters.source);
	set('type', filters.type);
	set('status', filters.status);
	set('hidden', filters.showHidden ? '1' : '');
	set('not-interested', filters.showNotInterested ? '1' : '');
	return next;
}

export function hasFilters(filters: FeedFilters): boolean {
	return Boolean(
		filters.source ||
		filters.type ||
		filters.status ||
		filters.showHidden ||
		filters.showNotInterested
	);
}

export const NO_FILTERS: FeedFilters = {
	source: '',
	type: '',
	status: '',
	showHidden: false,
	showNotInterested: false
};
