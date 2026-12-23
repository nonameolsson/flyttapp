// What the wishes page (Sökning > Önskemål, spec 7.2) works out about the wishes.
import { autoHidden } from '#lib/listings/feed.ts';
import type { SearchInput, Weights } from '#lib/preferences.ts';
import { scoreListing, type ScoringListing, type ScoringPreferences } from '#lib/scoring.ts';
import type { AreaCenter } from '#lib/area.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import type { DescribedWishes } from './describe.ts';

/** The two fields of a range are checked, and held back, together. */
export const WISH_PAIRS = {
	rent: ['rent_min', 'rent_max'],
	rooms: ['rooms_min', 'rooms_max']
} as const satisfies Record<string, readonly (keyof SearchInput)[]>;

export type WishPair = keyof typeof WISH_PAIRS;

/** The range a field belongs to, by its name in the form. */
export function pairOf(name: string | null | undefined): WishPair | null {
	for (const [pair, fields] of Object.entries(WISH_PAIRS)) {
		if ((fields as readonly string[]).includes(name ?? '')) return pair as WishPair;
	}
	return null;
}

/** A listing with what the hard filters need. */
export type CountedListing = ScoringListing & {
	position_looked_up: boolean;
	status: ListingStatusName;
};

/** The fields that hide homes, by the reason the score gives. */
const LIMITS = {
	over_budget: 'rent_max',
	too_far: 'radius_km',
	second_hand: 'second_hand',
	short_let: 'second_hand'
} as const;

export type Limit = (typeof LIMITS)[keyof typeof LIMITS];

/**
 * How many of the household's listings the feed shows with these limits
 * (spec 6), and which limit hides the most of the others.
 */
export function countShown(
	listings: readonly CountedListing[],
	preferences: ScoringPreferences,
	areas: { center: AreaCenter }[],
	now = new Date()
): { shown: number; hiding: Limit | null } {
	const hidden: Record<Limit, number> = { rent_max: 0, radius_km: 0, second_hand: 0 };
	for (const listing of listings) {
		const reason = autoHidden(
			listing.status,
			scoreListing(listing, preferences, areas, now),
			listing.position_looked_up
		);
		if (reason) hidden[LIMITS[reason]] += 1;
	}
	const total = hidden.rent_max + hidden.radius_km + hidden.second_hand;
	const [most] = (Object.keys(hidden) as Limit[]).sort((a, b) => hidden[b] - hidden[a]);
	return { shown: listings.length - total, hiding: total === 0 ? null : most };
}

/** Whether the move-in date is behind us; the score then counts it as today. */
export function moveInPassed(target: string | null, today: string): boolean {
	return target !== null && target < today;
}

/** The weights that still wait for a save, once one that carried `sent` is answered. */
export function unsentWeights(weights: Partial<Weights>, sent: Partial<Weights>): Partial<Weights> {
	return Object.fromEntries(
		Object.entries(weights).filter(([name, value]) => sent[name as keyof Weights] !== value)
	);
}

/**
 * What puts back the values a used proposal replaced. A field the member has
 * changed since is left alone (`kept`); null when nothing is left to put back.
 */
export function undoOf(
	proposal: DescribedWishes,
	previous: DescribedWishes,
	now: { search: SearchInput; weights: Weights }
): (DescribedWishes & { kept: boolean }) | null {
	let kept = false;
	const back = <T extends object>(suggested: Partial<T>, earlier: Partial<T>, current: T) =>
		Object.fromEntries(
			(Object.keys(suggested) as (keyof T)[])
				.filter((name) => earlier[name] !== suggested[name])
				.filter((name) => {
					const same = current[name] === suggested[name];
					if (!same) kept = true;
					return same;
				})
				.map((name) => [name, earlier[name]])
		) as Partial<T>;
	const search = back<SearchInput>(proposal.search, previous.search, now.search);
	const weights = back<Weights>(proposal.weights, previous.weights, now.weights);
	if (Object.keys(search).length + Object.keys(weights).length === 0) return null;
	return { search, weights, unused: [], kept };
}
