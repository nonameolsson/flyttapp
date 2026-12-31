// Rules for the listing feed (spec 7.2) that don't depend on the page: which
// listings count as new, which stamp a coupon gets, and filters in the URL.
import type { SignKind } from './warning-signs.ts';
import type { MonthlyCost } from '#lib/costs.ts';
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
	| 'position_looked_up'
	| 'type'
	| 'rooms'
	| 'size_m2'
	| 'rent_sek'
	| 'available_from'
	| 'available_to'
	| 'closes_at'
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
	/** The last day to answer the offer (spec 7.3). */
	answerBy: string | null;
	/** The day of an earlier offer, which saying Offered again fills in. */
	lastAnswerBy?: string | null;
	notInterested: boolean;
	/** A warning sign in the ad, or a flag by hand (spec 7.9). */
	warned?: boolean;
	/** The first open sign, to name on the label; null for a flag alone. */
	warnedSign?: SignKind | null;
	/** When the source stopped listing the home, if it has. */
	removed_at?: string | null;
	/** The household's rating after a viewing, for the saved view (spec 7.15). */
	rating?: RatingMark | null;
	/** How many times the rent the household's income is (spec 7.5). */
	incomeRatio?: number | null;
	/** The household's furniture that found no room, by name; null without an answer (spec 7.21). */
	furnitureLeft?: string[] | null;
	/** Kronor the rent was lowered by lately (spec 7.2). */
	rentLoweredBy?: number | null;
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
	isNew: boolean;
	/** From the alert or digest that opened the feed (`?new=`): pinned first. */
	fromAlert?: boolean;
};

/**
 * Listings outside a hard filter (too expensive, too far away) are hidden
 * from the feed, but only while nobody has acted on them: a listing the
 * household saved or applied for must never drop out of sight. Nor does a
 * distance counted from a looked-up position (spec 7.8) hide one, as the
 * position may be wrong: the home keeps its "too far" stamp in the list.
 */
export function autoHidden(
	status: ListingStatusName,
	result: Pick<ScoredListing, 'hidden'>,
	positionLookedUp = false
): ScoredListing['hidden'] {
	if (status !== 'new' || (positionLookedUp && result.hidden === 'too_far')) return null;
	return result.hidden;
}

export type Verdict =
	'hidden_over_budget' | 'second_hand' | 'short_let' | 'too_far' | 'over_budget' | 'strong_match';

/**
 * The one verdict stamp a coupon carries. A warning always wins, so a coupon
 * never says "strong match" and "too expensive" at once.
 */
export function verdict(
	result: Pick<ScoredListing, 'score' | 'hidden' | 'overBudget'>,
	alertThreshold: number
): Verdict | null {
	if (result.hidden === 'over_budget') return 'hidden_over_budget';
	if (result.hidden === 'second_hand' || result.hidden === 'short_let') return result.hidden;
	if (result.hidden === 'too_far') return 'too_far';
	if (result.overBudget) return 'over_budget';
	if (result.score >= alertThreshold) return 'strong_match';
	return null;
}

/** How far back "new" always reaches, however recent the previous visit. */
const NEW_FOR_HOURS = 24;

/**
 * The moment after which a listing counts as new: the previous visit, but
 * never less than a day back, so a quick look at the feed does not wipe the
 * marks before anyone has gone through the listings.
 */
export function newSince(previousVisit: string | null, now: Date): string {
	const dayBack = new Date(now.getTime() - NEW_FOR_HOURS * 3600_000).toISOString();
	if (!previousVisit || Number.isNaN(Date.parse(previousVisit))) return dayBack;
	const previous = new Date(previousVisit).toISOString();
	return previous < dayBack ? previous : dayBack;
}

/** The weights a new member starts with (user_preferences defaults). */
export const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = {
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0
};

/** How many of the member's weights differ from where everyone starts. */
export function changedWeights(weights: Readonly<Record<string, number>>): number {
	return Object.entries(DEFAULT_WEIGHTS).filter(
		([field, value]) => field in weights && Number(weights[field]) !== value
	).length;
}

/** From how many days ahead a last application day is stamped on the tag. */
export const CLOSES_SOON_DAYS = 7;

/**
 * Whether the tag names the last application day: `soon` as a stamp, `later`
 * on the date line. Only while the household can still act on it, as after
 * applying it asks nothing of them, and never once the day has passed.
 * `days` is how far off the day is, negative when it has passed.
 */
export function closing(status: ListingStatusName, days: number | null): 'soon' | 'later' | null {
	if (days === null || days < 0 || (status !== 'new' && status !== 'saved')) return null;
	return days <= CLOSES_SOON_DAYS ? 'soon' : 'later';
}

/** A home that said no, or that the household said no to: last in every order. */
export function hasEnded(status: ListingStatusName): boolean {
	return status === 'rejected' || status === 'declined';
}

/** How many of the panel's filters are on (its button's number). */
export function panelFilterCount(
	filters: Pick<FeedFilters, 'source' | 'type' | 'furniture'>
): number {
	return Number(filters.source !== '') + Number(filters.type !== '') + Number(filters.furniture);
}

/**
 * The feed's default order: listings from the alert that opened the feed
 * first, then by score, with those that ended last. Other orders (newest, cheapest, largest) are
 * `sortItems()` in feed-search.ts, which keeps this order for ties.
 */
export function compareFeedItems(
	alertIds: ReadonlySet<string>
): (
	a: { listing: { id: string; status: ListingStatusName }; result: { score: number } },
	b: { listing: { id: string; status: ListingStatusName }; result: { score: number } }
) => number {
	return (a, b) =>
		Number(alertIds.has(b.listing.id)) - Number(alertIds.has(a.listing.id)) ||
		Number(hasEnded(a.listing.status)) - Number(hasEnded(b.listing.status)) ||
		b.result.score - a.result.score;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Listing ids from a comma-separated list; anything else is ignored. */
export function parseIds(value: string | null, max: number): Set<string> {
	if (!value) return new Set();
	return new Set(
		value
			.split(',')
			.map((id) => id.trim())
			.filter((id) => UUID.test(id))
			.slice(0, max)
	);
}

/** Listing ids from an alert link (`/?new=id1,id2`); anything else is ignored. */
export function parseNewIds(value: string | null): Set<string> {
	return parseIds(value, 50);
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
	/** Only homes where all of the household's furniture seems to have room (spec 7.21). */
	furniture: boolean;
	/** Only listings marked new (since the previous visit, or from an alert). */
	onlyNew: boolean;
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
 * Whether a view lists a home. One whose ad is gone stays where the household
 * follows it, as an offer usually comes after the ad is taken down, but is no
 * longer among all homes.
 */
export function inFeedView(
	listing: { status: ListingStatusName; notInterested: boolean; removed_at?: string | null },
	view: FeedView
): boolean {
	if (view === 'all') return !listing.notInterested && !listing.removed_at;
	return listingView(listing) === view;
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
 * group except for offers and viewings. Offers come with the nearest day to
 * answer by first, then those without a day, then those whose day has passed;
 * viewings with the soonest first (unknown ones last).
 */
export function groupSaved<
	T extends {
		listing: { status: ListingStatusName; viewingAt: string | null; answerBy: string | null };
	}
>(
	items: readonly T[],
	/** The reader's day today, "2027-01-15". */
	today: string
): { group: SavedGroup; items: T[] }[] {
	const groups = new Map<SavedGroup, T[]>(SAVED_GROUPS.map((g) => [g, []]));
	for (const item of items) {
		const group = savedGroup(item.listing.status);
		if (group) groups.get(group)!.push(item);
	}
	const offerOrder = ({ listing: { answerBy } }: T) =>
		!answerBy ? '1' : answerBy >= today ? `0${answerBy}` : `2${answerBy}`;
	groups.get('offered')!.sort((a, b) => offerOrder(a).localeCompare(offerOrder(b)));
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
	'stena_fastigheter',
	'thule_fastigheter',
	'telge_bostader',
	'sollentunahem',
	'sveafastigheter',
	'balder',
	'bostadsformedlingen_stockholm',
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
		furniture: params.get('furniture') === 'room',
		onlyNew: params.get('show') === 'new',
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
	set('furniture', filters.furniture ? 'room' : '');
	set('show', filters.onlyNew ? 'new' : '');
	set('selected', filters.layout === 'map' ? filters.selected : '');
	return next;
}

/**
 * True when a filter narrows the feed. The view, the layout and the
 * selected listing are not filters.
 */
export function hasFilters(filters: FeedFilters): boolean {
	return Boolean(
		filters.source ||
		filters.type ||
		filters.furniture ||
		filters.showHidden ||
		filters.noPosition ||
		filters.onlyNew
	);
}

export const NO_FILTERS: Omit<FeedFilters, 'view' | 'layout' | 'selected'> = {
	source: '',
	type: '',
	showHidden: false,
	furniture: false,
	noPosition: false,
	onlyNew: false
};
