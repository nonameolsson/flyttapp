import { lettingOf } from '#lib/letting.ts';
import type { AreaCenter } from '#lib/area.ts';
import { detectCondition, type Condition } from '#lib/listings/text.ts';
import type { Listing, ListingSource, UserPreferences } from '#lib/supabase/database.types.ts';

/**
 * Listing scores (spec 6). Each factor gives a sub-score from 0 to 1, each
 * user weighs the factors with sliders from 0 ("don't care") to 10 ("really
 * important"), and
 *
 *     score = round(100 × Σ(weight × subscore) / Σ(weight))
 *
 * Missing data gives a neutral 0.5 and marks the factor as missing. Rent and
 * search radius are hard filters, and so is the member's answer about
 * second-hand homes; everything else only moves the score. Scores are computed on read, so a slider change re-ranks at once.
 */

export const FACTORS = [
	'price',
	'size',
	'freshness',
	'condition',
	'outdoor',
	'distance',
	'move_in',
	'commute'
] as const;

export type Factor = (typeof FACTORS)[number];

export type FactorScore = {
	factor: Factor;
	/** 0 to 1. */
	value: number;
	/** 0 to 10, the user's slider. */
	weight: number;
	/** True when the listing lacks the data, so the value is the neutral 0.5. */
	missing: boolean;
	/** Commute places whose time is still being looked up, counted as the neutral 0.5. */
	waiting?: number;
	/**
	 * True when the factor plays no part for this member: its weight is 0, or
	 * they have no wish for it (no move-in date, no commute places). The value
	 * is then a neutral 0.5 that says nothing about the listing.
	 */
	unused: boolean;
	/** Left out of the sum: freshness for a home let by queue time, a commute with no time known yet. */
	leftOut?: boolean;
};

export type ScoredListing = {
	/** 0 to 100. */
	score: number;
	factors: FactorScore[];
	/** The factors without data, a commute with some times still missing included. */
	missing: Factor[];
	/** Rent (with utilities, if the user counts them) above the user's max rent. */
	overBudget: boolean;
	/** Outside a hard filter: too expensive, a second-hand home the member ruled out, or too far away. */
	hidden: 'over_budget' | 'second_hand' | 'short_let' | 'too_far' | null;
	/** The monthly cost compared with the budget. */
	effectiveRent: number | null;
	/** Kilometres from the nearest area center, when the listing has coordinates. */
	distanceKm: number | null;
};

export type ScoringPreferences = Pick<
	UserPreferences,
	| 'weight_price'
	| 'weight_size'
	| 'weight_freshness'
	| 'weight_condition'
	| 'weight_outdoor'
	| 'weight_distance'
	| 'weight_move_in'
	| 'weight_commute'
	| 'commute_target_min'
	| 'commute_max_min'
	| 'rent_min'
	| 'rent_max'
	| 'over_budget_pct'
	| 'include_utilities'
	| 'radius_km'
	| 'rooms_min'
	| 'rooms_max'
	| 'target_move_in'
	| 'second_hand'
	| 'second_hand_min_months'
>;

export type ScoringListing = Pick<
	Listing,
	| 'title'
	| 'lat'
	| 'lng'
	| 'rooms'
	| 'rent_sek'
	| 'utilities_sek'
	| 'balcony'
	| 'garden'
	| 'build_year'
	| 'renovation_year'
	| 'available_from'
	| 'available_to'
	| 'contract_type'
	| 'first_seen_at'
> & {
	description?: string | null;
	sources?: Pick<ListingSource, 'source' | 'posted_at'>[];
	/**
	 * The described condition: the AI rating's value from 0 to 1 (issue #18) or
	 * what the keywords said, null when neither says; when absent the keywords
	 * are read here.
	 */
	condition?: number | Condition | null;
	/**
	 * Minutes to each of the member's commute places by their mode (spec 7.8),
	 * null where there is no route, undefined where the time is still being
	 * looked up; absent or empty when none is known.
	 */
	commute?: readonly (number | null | undefined)[] | null;
};

const NEUTRAL = 0.5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days over which freshness falls from 1 to 0 ("new listing, apply early"). */
const FRESHNESS_DAYS = 14;
/** Within this distance of the center, the distance sub-score is 1. */
const CENTER_KM = 0.5;
/** Move-in within this many days of the target date scores 1 ... */
const MOVE_IN_FULL_DAYS = 14;
/** ... falling to 0 at this many days away. */
const MOVE_IN_ZERO_DAYS = 120;
/** The home's newest year (built or renovated) scores 1 at this age or less ... */
const YEAR_FULL_AGE = 5;
/** ... falling to this value at YEAR_LOW_AGE years old. */
const YEAR_LOW_AGE = 60;
const YEAR_LOW_VALUE = 0.2;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 1 at or below `full`, falling linearly to 0 at `zero`. */
function falling(value: number, full: number, zero: number): number {
	if (value <= full) return 1;
	if (value >= zero) return 0;
	return 1 - (value - full) / (zero - full);
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
	const rad = Math.PI / 180;
	const dLat = (b.lat - a.lat) * rad;
	const dLng = (b.lng - a.lng) * rad;
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function dayNumber(date: string | Date): number {
	const d = typeof date === 'string' ? new Date(date) : date;
	return Math.floor(d.getTime() / DAY_MS);
}

/** The highest monthly rent shown at all: max rent plus the over-budget allowance. */
export function rentCutoff(prefs: Pick<ScoringPreferences, 'rent_max' | 'over_budget_pct'>) {
	return prefs.rent_max * (1 + prefs.over_budget_pct / 100);
}

function priceScore(rent: number | null, prefs: ScoringPreferences): number | null {
	if (rent === null) return null;
	return falling(rent, prefs.rent_min, rentCutoff(prefs));
}

function sizeScore(rooms: number | null, prefs: ScoringPreferences): number | null {
	if (rooms === null) return null;
	if (rooms >= prefs.rooms_min && rooms <= prefs.rooms_max) return 1;
	// Each room outside the preferred range costs a third.
	const off = rooms < prefs.rooms_min ? prefs.rooms_min - rooms : rooms - prefs.rooms_max;
	return clamp01(1 - off / 3);
}

function freshnessScore(listing: ScoringListing, now: Date): number {
	const posted = (listing.sources ?? [])
		.map((source) => source.posted_at)
		.filter((value): value is string => !!value)
		.sort()[0];
	const days = dayNumber(now) - dayNumber(posted ?? listing.first_seen_at);
	return falling(Math.max(0, days), 0, FRESHNESS_DAYS);
}

/**
 * Condition first (the AI rating, else the text's keywords), then the newest of the build and
 * renovation years. A missing year is neutral, not a penalty (spec 6, Q7).
 */
function conditionScore(listing: ScoringListing, now: Date): number | null {
	const described =
		listing.condition !== undefined
			? listing.condition
			: detectCondition(`${listing.title ?? ''}\n${listing.description ?? ''}`);
	const rated =
		typeof described === 'number'
			? described
			: described === 'good'
				? 1
				: described === 'poor'
					? 0.1
					: null;

	const newest = Math.max(listing.build_year ?? 0, listing.renovation_year ?? 0);
	let years: number | null = null;
	if (newest > 0) {
		const age = now.getUTCFullYear() - newest;
		years = YEAR_LOW_VALUE + (1 - YEAR_LOW_VALUE) * falling(age, YEAR_FULL_AGE, YEAR_LOW_AGE);
	}

	if (rated !== null && years !== null) return 0.7 * rated + 0.3 * years;
	return rated ?? years;
}

function outdoorScore(listing: ScoringListing): number | null {
	if (listing.garden) return 1;
	if (listing.balcony) return 0.7;
	if (listing.garden === false && listing.balcony === false) return 0;
	return null;
}

function moveInScore(listing: ScoringListing, prefs: ScoringPreferences, now: Date) {
	// No target date: neutral, but the listing is not missing anything.
	if (!prefs.target_move_in) return { value: NEUTRAL, missing: false };
	if (!listing.available_from) return { value: NEUTRAL, missing: true };
	// A date in the past means "available now", and a passed wish "as soon as possible".
	const today = dayNumber(now);
	const available = Math.max(dayNumber(listing.available_from), today);
	const days = Math.abs(available - Math.max(dayNumber(prefs.target_move_in), today));
	return { value: falling(days, MOVE_IN_FULL_DAYS, MOVE_IN_ZERO_DAYS), missing: false };
}

/** The same day `months` later, or that month's last day when it is shorter. */
function monthsLater(day: number, months: number): number {
	const from = new Date(day * DAY_MS);
	const year = from.getUTCFullYear();
	const month = from.getUTCMonth() + months;
	const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return Math.floor(Date.UTC(year, month, Math.min(from.getUTCDate(), last)) / DAY_MS);
}

/**
 * Why the member's answer about second-hand homes rules this one out, or null
 * (spec 6). A let counts from its first day, or today when that is missing or
 * past, through its last. An unknown contract and a let without an end date
 * are never ruled out.
 */
export function secondHandRuledOut(
	listing: Pick<ScoringListing, 'contract_type' | 'available_from' | 'available_to'>,
	prefs: Pick<ScoringPreferences, 'second_hand' | 'second_hand_min_months'>,
	now = new Date()
): 'second_hand' | 'short_let' | null {
	if (listing.contract_type !== 'second_hand') return null;
	if (prefs.second_hand === 'no') return 'second_hand';
	if (prefs.second_hand !== 'min_months' || !listing.available_to) return null;
	const { start, end } = letDays(listing.available_from, listing.available_to, now);
	return end < monthsLater(start, prefs.second_hand_min_months) ? 'short_let' : null;
}

/** The days a let still offers: from its first day, or today, to the day after its last. */
function letDays(from: string | null, to: string, now: Date) {
	const today = dayNumber(now);
	return {
		start: from ? Math.max(dayNumber(from), today) : today,
		// Both days are lived in: 1 January to 31 December is twelve months.
		end: dayNumber(to) + 1,
		started: !from || dayNumber(from) < today
	};
}

/**
 * The whole months a let still offers, and whether that is what is left of one
 * that has started or has no first day.
 */
export function letLength(
	from: string | null,
	to: string,
	now = new Date()
): { months: number; left: boolean } {
	const { start, end, started } = letDays(from, to, now);
	let months = 0;
	while (monthsLater(start, months + 1) <= end) months++;
	return { months, left: started };
}

/**
 * 1 at or below the member's target time, falling to 0 at their maximum,
 * averaged over their commute places. A place with no route counts as 0, one
 * whose time is not known yet as the neutral 0.5; null when none is known.
 */
export function commuteScore(
	minutes: readonly (number | null | undefined)[] | null | undefined,
	prefs: Pick<ScoringPreferences, 'commute_target_min' | 'commute_max_min'>
): number | null {
	if (!minutes || minutes.every((value) => value === undefined)) return null;
	const values = minutes.map((value) => {
		if (value === undefined) return NEUTRAL;
		if (value === null) return 0;
		return falling(Number(value), prefs.commute_target_min, prefs.commute_max_min);
	});
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Kilometres from the nearest center, or null without coordinates or areas. */
export function nearestCenterKm(
	point: { lat: number | null; lng: number | null },
	areas: { center: AreaCenter }[]
): number | null {
	if (point.lat === null || point.lng === null || areas.length === 0) return null;
	const at = { lat: point.lat, lng: point.lng };
	return Math.min(...areas.map((area) => distanceKm(area.center, at)));
}

/**
 * Scores one listing for one user (spec 6). Distance is measured to the
 * nearest of the household's search areas (7.10).
 */
export function scoreListing(
	listing: ScoringListing,
	prefs: ScoringPreferences,
	areas: { center: AreaCenter }[],
	now = new Date()
): ScoredListing {
	const effectiveRent =
		listing.rent_sek === null
			? null
			: listing.rent_sek + (prefs.include_utilities ? (listing.utilities_sek ?? 0) : 0);

	const km = nearestCenterKm(listing, areas);

	const moveIn = moveInScore(listing, prefs, now);
	// Without travel times the commute is neutral; it only counts as missing
	// data once the member gives it a weight.
	const commute = commuteScore(listing.commute, prefs);
	const waiting = (listing.commute ?? []).filter((minutes) => minutes === undefined).length;
	const raw: Record<Factor, { value: number | null; missing?: boolean; noWish?: boolean }> = {
		price: { value: priceScore(effectiveRent, prefs) },
		size: { value: sizeScore(listing.rooms, prefs) },
		freshness: { value: freshnessScore(listing, now) },
		condition: { value: conditionScore(listing, now) },
		outdoor: { value: outdoorScore(listing) },
		distance: { value: km === null ? null : falling(km, CENTER_KM, Number(prefs.radius_km)) },
		move_in: { ...moveIn, noWish: !prefs.target_move_in },
		commute: {
			value: commute,
			missing: commute === null && (prefs.weight_commute ?? 0) > 0,
			noWish: commute === null && (prefs.weight_commute ?? 0) === 0
		}
	};

	const weights: Record<Factor, number> = {
		price: prefs.weight_price,
		size: prefs.weight_size,
		freshness: prefs.weight_freshness,
		condition: prefs.weight_condition,
		outdoor: prefs.weight_outdoor,
		distance: prefs.weight_distance,
		move_in: prefs.weight_move_in,
		// Before its migration the column is missing; then it simply weighs nothing.
		commute: prefs.weight_commute ?? 0
	};

	// Let by queue time, how new the ad is decides nothing (spec 6): freshness
	// is left out of the sum, which a neutral value would not do.
	const sourceNames = (listing.sources ?? []).map((s) => s.source);
	const byQueue = lettingOf(listing.contract_type, sourceNames) === 'queue';

	const factors: FactorScore[] = FACTORS.map((factor) => {
		const { value, missing, noWish } = raw[factor];
		// With no travel time known yet, a neutral value would lower a good home until the next
		// run has looked them up: the score stays what it was, marked as incomplete.
		const pending = factor === 'commute' && waiting > 0 && value === null;
		const idle = factor === 'freshness' && byQueue;
		const leftOut = idle || pending;
		return {
			factor,
			value: value ?? NEUTRAL,
			weight: weights[factor],
			missing: missing ?? value === null,
			...(factor === 'commute' && waiting > 0 ? { waiting } : {}),
			...(leftOut ? { leftOut } : {}),
			unused: weights[factor] === 0 || Boolean(noWish) || idle
		};
	});

	const counted = factors.filter((f) => !f.leftOut);
	const totalWeight = counted.reduce((sum, f) => sum + f.weight, 0);
	const weighted = counted.reduce((sum, f) => sum + f.weight * f.value, 0);
	const score = totalWeight === 0 ? 50 : Math.round((100 * weighted) / totalWeight);

	// Too far comes last: a distance from a looked-up position hides nothing
	// (`autoHidden()`), and must not let a ruled-out let through with it.
	const tooDear = effectiveRent !== null && effectiveRent > rentCutoff(prefs);
	let hidden: ScoredListing['hidden'] = tooDear
		? 'over_budget'
		: secondHandRuledOut(listing, prefs, now);
	if (!hidden && km !== null && km > Number(prefs.radius_km)) hidden = 'too_far';

	return {
		score,
		factors,
		missing: factors.filter((f) => (f.missing || f.waiting) && !f.unused).map((f) => f.factor),
		overBudget: effectiveRent !== null && effectiveRent > prefs.rent_max,
		hidden,
		effectiveRent,
		distanceKm: km
	};
}
