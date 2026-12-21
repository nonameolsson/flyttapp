// Rules for the listing feed (spec 7.2) that don't depend on the page: which
// listings count as new, which stamp a coupon gets, and filters in the URL.
import type { MonthlyCost, RentCheck } from '#lib/costs.ts';
import type { RatingMark } from '#lib/ratings.ts';
import type { ScoredListing } from '#lib/scoring.ts';
import type {
	Listing,
	ListingSourceName,
	ListingStatusName,
	ListingType
} from '#lib/supabase/database.types.ts';

/**
 * The most listings the feed loads, newest first. A search's words are
 * matched over the same listings, so a word never finds one the feed lacks.
 */
export const FEED_LISTING_LIMIT = 500;

/** A listing as the feed's load shapes it (src/routes/(app)/+page.server.ts). */
export type FeedListing = Pick<
	Listing,
	| 'id'
	| 'title'
	| 'address'
	| 'area'
	| 'lat'
	| 'lng'
	| 'type'
	| 'rooms'
	| 'size_m2'
	| 'rent_sek'
	| 'available_from'
	| 'first_seen_at'
	| 'balcony'
	| 'garden'
	| 'furnished'
	| 'contract_type'
> & {
	sources: { source: ListingSourceName; posted_at: string | null }[];
	image: string | null;
	status: ListingStatusName;
	viewingAt: string | null;
	notInterested: boolean;
	/** The household's rating after a viewing, for the saved view (spec 7.15). */
	rating?: RatingMark | null;
	/** The AI summary's line and how many things to ask about (issue #55). */
	summary?: { text: string; flags: number } | null;
};

/**
 * A listing with everything the feed works out for it: its score, whether a
 * hard filter hides it, the stamp it carries, its monthly cost and whether it
 * is new. The list and the map both show these, so the score is made once.
 */
export type FeedItem = {
	listing: FeedListing;
	result: ScoredListing;
	hidden: ScoredListing['hidden'];
	verdict: Verdict | null;
	cost: MonthlyCost | null;
	check: RentCheck | null;
	isNew: boolean;
};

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

/**
 * The feed's three views: everything to go through, the household's own
 * listings (saved or further along), and the ones marked "not interested".
 */
export type FeedView = 'all' | 'saved' | 'not_interested';

export type FeedFilters = {
	view: FeedView;
	/** The list of key tags, or the same listings as pins on a map (spec 7.8). */
	layout: FeedLayout;
	source: '' | ListingSourceName;
	type: '' | ListingType;
	showHidden: boolean;
	/** Only listings that have no coordinates, so they are not on the map. */
	noPosition: boolean;
	/** The listing selected on the map, '' for none. */
	selected: string;
};

export type FeedLayout = 'list' | 'map';

/** Which view a listing belongs to besides "all". */
export function listingView(listing: {
	status: ListingStatusName;
	notInterested: boolean;
}): Exclude<FeedView, 'all'> | null {
	if (listing.notInterested) return 'not_interested';
	return listing.status === 'new' ? null : 'saved';
}

/**
 * The groups of the saved view, in the order they need attention: what is
 * on offer, upcoming viewings, applications, listings only saved, and last
 * the ones that have ended.
 */
export const SAVED_GROUPS = ['offered', 'viewing', 'applied', 'saved', 'closed'] as const;
export type SavedGroup = (typeof SAVED_GROUPS)[number];

export function savedGroup(status: ListingStatusName): SavedGroup | null {
	switch (status) {
		case 'offered':
			return 'offered';
		case 'viewing_booked':
			return 'viewing';
		case 'applied':
			return 'applied';
		case 'saved':
			return 'saved';
		case 'signed':
		case 'rejected':
		case 'declined':
			return 'closed';
		default:
			return null;
	}
}

/**
 * Splits saved listings into their groups, keeping the given order within a
 * group except for viewings, which come soonest first (unknown times last).
 */
export function groupSaved<
	T extends { listing: { status: ListingStatusName; viewingAt: string | null } }
>(items: readonly T[]): { group: SavedGroup; items: T[] }[] {
	const groups = new Map<SavedGroup, T[]>(SAVED_GROUPS.map((g) => [g, []]));
	for (const item of items) {
		const group = savedGroup(item.listing.status);
		if (group) groups.get(group)!.push(item);
	}
	groups
		.get('viewing')!
		.sort((a, b) =>
			(a.listing.viewingAt ?? '\uffff').localeCompare(b.listing.viewingAt ?? '\uffff')
		);
	return SAVED_GROUPS.map((group) => ({ group, items: groups.get(group)! })).filter(
		({ items: list }) => list.length > 0
	);
}

const SOURCES: readonly ListingSourceName[] = [
	'manual',
	'facebook',
	'qasa',
	'simrishamns_bostader',
	'mkb_fastighets_ab',
	'hkm',
	'stangastaden',
	'boio'
];
const TYPES: readonly ListingType[] = ['apartment', 'house', 'room', 'other'];
const LAYOUTS: readonly FeedLayout[] = ['list', 'map'];
const VIEWS: readonly FeedView[] = ['all', 'saved', 'not_interested'];
const VIEW_PARAM: Record<FeedView, string> = {
	all: '',
	saved: 'saved',
	not_interested: 'not-interested'
};

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): '' | T {
	return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

/** Filters kept in the URL, so they survive a reload and the way back from a listing. */
export function filtersFromUrl(params: Pick<URLSearchParams, 'get'>): FeedFilters {
	const view = VIEWS.find((v) => v !== 'all' && VIEW_PARAM[v] === params.get('view')) ?? 'all';
	const selected = params.get('selected') ?? '';
	return {
		view,
		layout: oneOf(params.get('layout'), LAYOUTS) || 'list',
		source: oneOf(params.get('source'), SOURCES),
		type: oneOf(params.get('type'), TYPES),
		showHidden: params.get('hidden') === '1',
		noPosition: params.get('position') === 'none',
		// Only on the map; an id that is not a listing id is ignored.
		selected: UUID.test(selected) ? selected : ''
	};
}

/** Writes the filters into a copy of the URL's query, keeping other parameters. */
export function filtersToUrl(
	params: Pick<URLSearchParams, 'toString'>,
	filters: FeedFilters
): URLSearchParams {
	const next = new URLSearchParams(params.toString());
	const set = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
	set('view', VIEW_PARAM[filters.view]);
	set('layout', filters.layout === 'map' ? 'map' : '');
	set('source', filters.source);
	set('type', filters.type);
	set('hidden', filters.showHidden ? '1' : '');
	set('position', filters.noPosition ? 'none' : '');
	set('selected', filters.layout === 'map' ? filters.selected : '');
	return next;
}

/**
 * True when the source or type filter narrows the feed. The view, the layout
 * and the selected listing are not filters.
 */
export function hasFilters(filters: FeedFilters): boolean {
	return Boolean(filters.source || filters.type || filters.showHidden || filters.noPosition);
}

export const NO_FILTERS: Omit<FeedFilters, 'view' | 'layout' | 'selected'> = {
	source: '',
	type: '',
	showHidden: false,
	noPosition: false
};
