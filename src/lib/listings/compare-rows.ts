import {
	monthlyCost,
	moveInCost,
	type CostSettings,
	type Deposit,
	type Included
} from '#lib/costs.ts';
import type { AreaCenter } from '#lib/area.ts';
import { bestColumns } from '#lib/listings/compare.ts';
import { signLabel } from '#lib/listings/warning-labels.ts';
import type { SignKind } from '#lib/listings/warning-signs.ts';
import {
	formatNumber,
	formatShortDate,
	formatShortDateTime,
	statusLabel
} from '#lib/listings/labels.ts';
import { travelModeLabel, travelText } from '#lib/places/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	agreement,
	onlyRating,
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
	/** The unit of every value, shown once beside the label. */
	unit?: string;
	/** A remark under a home's value, such as a rent over the reader's limit. */
	remarks?: (string | null)[];
	/** What an unknown value says here, when "missing" would be wrong. */
	missing?: string;
};

/** The parts of the table, in order; every row belongs to one. */
export type CompareGroupKey = 'score' | 'costs' | 'home' | 'place' | 'dates' | 'rating' | 'status';

/** One home with everything the rows need. */
export type CompareListing = Omit<ScoringListing, 'sources' | 'commute'> &
	Pick<Listing, 'id' | 'type' | 'area' | 'size_m2' | 'closes_at' | 'contract_type'> & {
		sources: Pick<ListingSource, 'source' | 'posted_at'>[];
		included: Included;
		deposit: Deposit | null;
		status: ListingStatusName;
		viewingAt: string | null;
		/** For an offered home: its last day to answer, and what saying no costs. */
		answerBy?: string | null;
		refusal?: string | null;
		ratings: ListingRatings;
		/** Its warning signs (spec 7.9): the open ones, the household's flag, and whether the ad was read for any. */
		warnings: { signs: SignKind[]; flagged: boolean; looked: boolean };
	};

/** A member the homes are scored for: the reader first, then the other. */
export type CompareMember = {
	/** Null for the reader. */
	name: string | null;
	prefs: ScoringPreferences & { commute_mode: TravelMode };
	/** Minutes to the member's commute places, by listing id (`loadCommute()`). */
	commute: Record<string, (number | null | undefined)[]>;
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
	better: 'high' | 'low',
	unit?: string
): CompareRow {
	return {
		key,
		label,
		unit,
		values: values.map((n) => (typeof n === 'number' ? format(n) : null)),
		best: [...bestColumns(values, better)]
	};
}

/**
 * A row of costs where some are "at least": part of them is unknown. Such a
 * cost is never the best one, since what is missing could make it the dearest.
 */
function costs(
	key: string,
	label: string,
	values: ({ total: number; open: boolean } | null)[],
	unit: string
): CompareRow {
	const row = numbers(
		key,
		label,
		values.map((cost) => cost?.total),
		kronor,
		'low',
		unit
	);
	return {
		...row,
		values: values.map((cost, i) =>
			cost?.open ? m.compare_at_least({ amount: kronor(cost.total) }) : row.values[i]
		),
		best: row.best.filter((i) => !values[i]?.open)
	};
}

/** Kronor without the unit, which stands beside the row's label. */
const kronor = (value: number) => formatNumber(Math.round(value));

function outdoor({ garden, balcony }: CompareListing): string | null {
	if (garden && balcony) return `${m.listing_field_garden()}, ${m.listing_field_balcony()}`;
	if (garden) return m.listing_field_garden();
	if (balcony) return m.listing_field_balcony();
	return garden === false && balcony === false ? m.listing_no() : null;
}

/** The described condition in words: the AI rating's level (issue #18), else what the text's keywords say. */
function described(value: CompareListing['condition']): string | null {
	if (typeof value === 'number') {
		const level =
			value >= 1
				? m.compare_condition_as_new()
				: value >= 0.5
					? m.compare_condition_kept()
					: value >= 0.2
						? m.compare_condition_worn()
						: m.compare_condition_run_down();
		return m.compare_condition_ai({ condition: level });
	}
	if (value === 'good') return m.compare_condition_good();
	return value === 'poor' ? m.compare_condition_poor() : null;
}

function condition(listing: CompareListing): string | null {
	const parts = [
		described(listing.condition),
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
function aspectList(
	rated: Agreement | null,
	state: 'agree' | 'differ',
	name: string
): string | null {
	if (!rated || rated.agree.length + rated.differ.length === 0) return null;
	if (rated[state].length === 0) return m.compare_rating_none();
	return rated[state]
		.map(({ aspect, a, b }) =>
			m.compare_rating_item({
				aspect: ratingLabel[aspect](),
				a: String(a),
				b: String(b),
				name
			})
		)
		.join(', ');
}

export function compareRows(
	input: CompareInput,
	scores: ScoredListing[][] = compareScores(input)
): CompareRow[] {
	const { listings, members, travel, costs: settings, timeZone, now } = input;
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

	// Whose rating is whose: the reader is "you", the other member by name.
	const otherName = members[1]?.name ?? m.compare_other_member();
	const agreements = listings.map((listing) => bothRatings(listing.ratings));
	const overall = listings.map(({ ratings: { mine, other } }) =>
		mine && other?.revealed && mine.overall !== null && other.overall !== null
			? { a: mine.overall, b: other.overall, mean: (mine.overall + other.overall) / 2 }
			: null
	);
	// Only one of them was there: that member's rating, never as both's.
	const only = listings.map(({ ratings }) => onlyRating(ratings));

	// A warning stands beside the scores, so homes are never weighed without it.
	const warnings = listings.map(({ warnings: { signs, flagged, looked } }) => {
		const found = [...new Set(signs)].map((kind) => signLabel[kind]());
		if (flagged) found.unshift(m.warning_flagged());
		if (found.length === 0) return looked ? m.compare_no_warnings() : null;
		return found.map((name, i) => (i > 0 ? name.toLocaleLowerCase() : name)).join(', ');
	});
	const anyWarning = listings.some(
		({ warnings: { signs, flagged } }) => flagged || signs.length > 0
	);

	return [
		...(anyWarning
			? [
					{
						...words('warnings', m.warning_title(), warnings),
						missing: m.compare_warnings_unread()
					}
				]
			: []),
		...members.map((member, i) =>
			numbers(
				i === 0 ? 'score' : 'score_other',
				member.name === null ? m.compare_score_mine() : m.compare_score_of({ name: member.name }),
				scores[i].map((scored) => scored.score),
				String,
				'high'
			)
		),
		{
			...numbers(
				'rent',
				m.listing_field_rent(),
				listings.map((l) => l.rent_sek),
				kronor,
				'low',
				m.unit_sek_month()
			),
			remarks: scores[0].map((scored) => (scored.overBudget ? m.compare_over_limit() : null))
		},
		costs(
			'cost',
			m.cost_title(),
			listings.map((listing) => {
				const cost = monthlyCost(listing, settings);
				return cost && { total: cost.total, open: cost.incomplete };
			}),
			m.unit_sek_month()
		),
		costs(
			'move_in_cost',
			m.move_in_title(),
			listings.map((listing) => {
				const cost = moveInCost(listing, settings);
				return cost && { total: cost.total, open: cost.incomplete };
			}),
			m.compare_unit_sek()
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
			formatNumber,
			'high',
			'm²'
		),
		...known(words('outdoor', m.factor_outdoor(), listings.map(outdoor))),
		...known(words('condition', m.factor_condition(), listings.map(condition))),
		...known(
			words(
				'area',
				m.compare_area(),
				listings.map((l) => l.area)
			)
		),
		numbers(
			'distance',
			m.compare_distance(),
			scores[0].map((scored) => scored.distanceKm),
			formatNumber,
			'low',
			'km'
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
			// The household's rating after a viewing (spec 7.15): the mean, then both; or the one there is.
			key: 'rating',
			label: m.rating_compare_row(),
			values: listings.map(({ ratings: { mine, other } }, i) => {
				const both = overall[i];
				if (both) {
					return m.compare_rating_value({
						mean: formatNumber(both.mean),
						a: String(both.a),
						b: String(both.b),
						name: otherName
					});
				}
				const one = only[i];
				if (one?.overall) {
					const value = String(one.overall);
					return one.own
						? m.compare_rating_only_you({ value })
						: m.compare_rating_only({ value, name: otherName });
				}
				return Number(mine !== null) + Number(other !== null) === 1 ? m.rating_mark_one() : null;
			}),
			best: [
				...bestColumns(
					overall.map((both, i) => both?.mean ?? only[i]?.overall),
					'high'
				)
			],
			missing: m.compare_not_rated()
		},
		...known({
			...words(
				'rating_agree',
				m.compare_rating_agree(),
				agreements.map((a) => aspectList(a, 'agree', otherName))
			),
			missing: m.compare_not_both_rated()
		}),
		...known({
			...words(
				'rating_differ',
				m.compare_rating_differ(),
				agreements.map((a) => aspectList(a, 'differ', otherName))
			),
			missing: m.compare_not_both_rated()
		}),
		words(
			'status',
			m.status_title(),
			listings.map((l) => statusLabel[l.status]())
		),
		{
			...plain(
				'viewing',
				m.compare_viewing(),
				listings.map((l) => (l.viewingAt ? formatShortDateTime(l.viewingAt, timeZone, now) : null))
			),
			missing: m.compare_no_viewing()
		},
		// Only beside an offer: between two, saying yes to one is saying no to the other.
		...(listings.some((l) => l.status === 'offered')
			? [
					plain(
						'answer_by',
						m.compare_answer_by(),
						listings.map((l) => date(l.answerBy ?? null))
					),
					words(
						'refusal',
						m.compare_refusal(),
						listings.map((l) => l.refusal ?? null)
					)
				]
			: [])
	];
}

const GROUP_OF: Record<string, CompareGroupKey> = {
	warnings: 'score',
	rent: 'costs',
	cost: 'costs',
	move_in_cost: 'costs',
	rooms: 'home',
	size: 'home',
	outdoor: 'home',
	condition: 'home',
	area: 'place',
	distance: 'place',
	available_from: 'dates',
	closes_at: 'dates',
	rating: 'rating',
	rating_agree: 'rating',
	rating_differ: 'rating',
	status: 'status',
	viewing: 'status',
	answer_by: 'status',
	refusal: 'status'
};

function groupOf(key: string): CompareGroupKey {
	if (key.startsWith('score')) return 'score';
	return key.startsWith('travel_') ? 'place' : GROUP_OF[key];
}

/**
 * The rows as the page lays them out: the ones that tell the homes apart, by
 * group, and the ones that are the same for every home, to fold away. The
 * scores always stay in the table: that two homes score the same is news.
 */
export function layoutRows(rows: readonly CompareRow[]): {
	groups: { key: CompareGroupKey; rows: CompareRow[] }[];
	same: CompareRow[];
} {
	const groups: { key: CompareGroupKey; rows: CompareRow[] }[] = [];
	const same: CompareRow[] = [];
	for (const row of rows) {
		const key = groupOf(row.key);
		const equal =
			row.values.every((value) => value === row.values[0]) &&
			(row.remarks ?? []).every((remark) => remark === row.remarks?.[0]);
		if (key !== 'score' && equal) {
			same.push(row);
			continue;
		}
		const group = groups.find((g) => g.key === key);
		if (group) group.rows.push(row);
		else groups.push({ key, rows: [row] });
	}
	return { groups, same };
}
