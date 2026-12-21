import {
	monthlyCost,
	moveInCost,
	type CostSettings,
	type Deposit,
	type Included
} from '#lib/costs.ts';
import type { AreaCenter } from '#lib/area.ts';
import { bestColumns } from '#lib/listings/compare.ts';
import {
	formatAmount,
	formatNumber,
	formatRent,
	formatShortDate,
	formatShortDateTime,
	statusLabel
} from '#lib/listings/labels.ts';
import { travelModeLabel, travelText } from '#lib/places/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	agreement,
	ratingLabel,
	ratingValues,
	type Agreement,
	type ListingRatings
} from '#lib/ratings.ts';
import {
	scoreListing,
	type ScoredListing,
	type ScoringListing,
	type ScoringPreferences
} from '#lib/scoring.ts';
import type {
	Listing,
	ListingSource,
	ListingStatusName,
	TravelMode
} from '#lib/supabase/database.types.ts';

/**
 * The compare table's rows (spec 7.3). Built in one place, so the page and
 * the AI summary of the differences read the very same values, and each
 * claim in the summary can point to its row by key.
 */

export type CompareRow = {
	/** Stable name of the row: its address on the page and what a claim points to. */
	key: string;
	label: string;
	/** One value per home; null when unknown. */
	values: (string | null)[];
	/** The columns with the best value, to mark them. */
	best: number[];
	/** The values are words rather than one figure. */
	words?: boolean;
};

/** One home with everything the rows need. */
export type CompareListing = Omit<ScoringListing, 'sources' | 'commute'> &
	Pick<Listing, 'id' | 'type' | 'size_m2' | 'closes_at'> & {
		sources: Pick<ListingSource, 'posted_at'>[];
		included: Included;
		deposit: Deposit | null;
		status: ListingStatusName;
		viewingAt: string | null;
		ratings: ListingRatings;
	};

/** A member the homes are scored for: the reader first, then the other. */
export type CompareMember = {
	/** Null for the reader. */
	name: string | null;
	prefs: ScoringPreferences & { commute_mode: TravelMode };
	/** Minutes to the member's commute places, by listing id (`loadCommute()`). */
	commute: Record<string, (number | null)[]>;
};

/** Travel times from every home to one place by one mode, in the homes' order. */
export type CompareTravel = {
	place: string;
	mode: TravelMode;
	/** Null when there is no route, undefined when not computed yet. */
	minutes: (number | null | undefined)[];
};

export type CompareInput = {
	listings: CompareListing[];
	members: CompareMember[];
	travel: CompareTravel[];
	areas: { center: AreaCenter }[];
	costs: CostSettings;
	timeZone: string;
	now: Date;
};

/** Each member's score of each home: `scores[member][home]`. */
export function compareScores(input: CompareInput): ScoredListing[][] {
	return input.members.map((member) =>
		input.listings.map((listing) =>
			scoreListing(
				{ ...listing, commute: member.commute[listing.id] ?? null },
				member.prefs,
				input.areas,
				input.now
			)
		)
	);
}

function numbers(
	key: string,
	label: string,
	values: (number | null | undefined)[],
	format: (value: number) => string,
	better: 'high' | 'low'
): CompareRow {
	return {
		key,
		label,
		values: values.map((n) => (typeof n === 'number' ? format(n) : null)),
		best: [...bestColumns(values, better)]
	};
}

function outdoor({ garden, balcony }: CompareListing): string | null {
	if (garden && balcony) return `${m.listing_field_garden()}, ${m.listing_field_balcony()}`;
	if (garden) return m.listing_field_garden();
	if (balcony) return m.listing_field_balcony();
	return garden === false && balcony === false ? m.listing_no() : null;
}

function condition(listing: CompareListing): string | null {
	const parts = [
		listing.condition === 'good' ? m.compare_condition_good() : null,
		listing.condition === 'poor' ? m.compare_condition_poor() : null,
		listing.build_year ? m.compare_built({ year: String(listing.build_year) }) : null,
		listing.renovation_year ? m.compare_renovated({ year: String(listing.renovation_year) }) : null
	].filter((part) => part !== null);
	const text = parts.join(', ');
	return text ? text[0].toLocaleUpperCase() + text.slice(1) : null;
}

/** Both ratings of a home, once both are revealed (spec 7.15). */
function bothRatings({ mine, other }: ListingRatings) {
	return mine && other?.revealed ? agreement(ratingValues(mine), ratingValues(other)) : null;
}

/** The aspects both rated that they agree or differ on; "none" is not the same as not rated. */
function aspectList(rated: Agreement | null, state: 'agree' | 'differ'): string | null {
	if (!rated || rated.agree.length + rated.differ.length === 0) return null;
	if (rated[state].length === 0) return m.compare_rating_none();
	return rated[state]
		.map(({ aspect, a, b }) =>
			m.rating_differ_item({ aspect: ratingLabel[aspect](), a: String(a), b: String(b) })
		)
		.join(', ');
}

export function compareRows(
	input: CompareInput,
	scores: ScoredListing[][] = compareScores(input)
): CompareRow[] {
	const { listings, members, travel, costs, timeZone, now } = input;
	const cost = listings.map((listing) => monthlyCost(listing, costs));
	const date = (value: string | null) => (value ? formatShortDate(value, timeZone, now) : null);
	const plain = (key: string, label: string, values: (string | null)[]): CompareRow => ({
		key,
		label,
		values,
		best: []
	});
	const words = (key: string, label: string, values: (string | null)[]): CompareRow => ({
		...plain(key, label, values),
		words: true
	});
	/** Rows that only take up space when no home has a value. */
	const known = (row: CompareRow) => (row.values.some((value) => value !== null) ? [row] : []);

	const agreements = listings.map((listing) => bothRatings(listing.ratings));
	const overall = listings.map(({ ratings: { mine, other } }) =>
		mine && other?.revealed && mine.overall !== null && other.overall !== null
			? { a: mine.overall, b: other.overall, mean: (mine.overall + other.overall) / 2 }
			: null
	);

	return [
		...members.map((member, i) =>
			numbers(
				i === 0 ? 'score' : 'score_other',
				member.name === null ? m.listing_box_score() : m.compare_score_of({ name: member.name }),
				scores[i].map((scored) => scored.score),
				String,
				'high'
			)
		),
		numbers(
			'rent',
			m.listing_field_rent(),
			listings.map((l) => l.rent_sek),
			formatRent,
			'low'
		),
		{
			...numbers(
				'cost',
				m.cost_title(),
				cost.map((c) => c?.total),
				formatRent,
				'low'
			),
			// "at least" when part of the cost is unknown.
			values: cost.map((c) =>
				c
					? c.incomplete
						? m.compare_at_least({ amount: formatRent(c.total) })
						: formatRent(c.total)
					: null
			)
		},
		numbers(
			'move_in_cost',
			m.move_in_title(),
			listings.map((l) => moveInCost(l, costs)?.total),
			formatAmount,
			'low'
		),
		numbers(
			'rooms',
			m.listing_field_rooms(),
			listings.map((l) => l.rooms),
			formatNumber,
			'high'
		),
		numbers(
			'size',
			m.listing_field_size(),
			listings.map((l) => l.size_m2),
			(v) => `${formatNumber(v)} m²`,
			'high'
		),
		...known(words('outdoor', m.factor_outdoor(), listings.map(outdoor))),
		...known(words('condition', m.factor_condition(), listings.map(condition))),
		numbers(
			'distance',
			m.listing_field_distance(),
			scores[0].map((scored) => scored.distanceKm),
			(km) => m.listing_distance({ km: formatNumber(km) }),
			'low'
		),
		...travel.map(({ place, mode, minutes }, i) => ({
			...numbers(
				`travel_${i + 1}`,
				m.compare_travel({ place, mode: travelModeLabel[mode]() }),
				minutes,
				travelText,
				'low'
			),
			values: minutes.map((value) => (value === undefined ? null : travelText(value)))
		})),
		plain(
			'available_from',
			m.listing_field_available_from(),
			listings.map((l) => date(l.available_from))
		),
		plain(
			'closes_at',
			m.listing_field_closes_at(),
			listings.map((l) => date(l.closes_at))
		),
		{
			// The household's rating after a viewing (spec 7.15): the mean, then both.
			key: 'rating',
			label: m.rating_compare_row(),
			values: listings.map(({ ratings: { mine, other } }, i) => {
				const both = overall[i];
				if (both) {
					return m.rating_compare_value({
						mean: formatNumber(both.mean),
						a: String(both.a),
						b: String(both.b)
					});
				}
				return Number(mine !== null) + Number(other !== null) === 1 ? m.rating_mark_one() : null;
			}),
			best: [
				...bestColumns(
					overall.map((both) => both?.mean),
					'high'
				)
			]
		},
		...known(
			words(
				'rating_agree',
				m.compare_rating_agree(),
				agreements.map((a) => aspectList(a, 'agree'))
			)
		),
		...known(
			words(
				'rating_differ',
				m.compare_rating_differ(),
				agreements.map((a) => aspectList(a, 'differ'))
			)
		),
		words(
			'status',
			m.status_title(),
			listings.map((l) => statusLabel[l.status]())
		),
		plain(
			'viewing',
			m.compare_viewing(),
			listings.map((l) => (l.viewingAt ? formatShortDateTime(l.viewingAt, timeZone, now) : null))
		)
	];
}
