import { SCB_RENT_YEAR, SCB_RENTS } from '#lib/rent-scb.ts';
import type { ContractType, Listing, ListingType } from '#lib/supabase/database.types.ts';

/**
 * How a home's rent compares with similar homes (spec 7.2): rent per m² beside
 * the median the database works out (`rent_comparison()`), which only answers
 * when there are enough homes to compare with. With too few, what tenants pay in
 * the municipality according to SCB is shown instead (`rent-scb.ts`), as a
 * rough guide without any verdict. Never part of the score.
 */

/** The listing types that are compared, each with its own kind only. */
export type ComparedType = Exclude<ListingType, 'other'>;

/** Fewer homes than this and there is no median (`private.comparable_rent()`). */
export const MIN_HOMES = 8;
/** Fewer homes than this and the page says the figure rests on few. */
export const FEW_HOMES = 15;
/** Within this many percent of the median the rent is like it. */
const ABOUT_THE_SAME = 10;
/** This far from the median, either way, the key tag says so. */
const FAR_APART = 25;
/** This far below, the page warns of a scam (spec 7.9 uses the same figure). */
const UNUSUALLY_LOW = 30;

export type RentComparison = {
	state: 'compared';
	/** This home's rent per m² and month, whole kronor. */
	perM2: number;
	/** The median of the homes like it, and what the middle half lies between. */
	median: number;
	low: number;
	high: number;
	/** How many homes the median rests on. */
	homes: number;
	/** Percent above the median, below it when negative. */
	difference: number;
	verdict: 'above' | 'below' | 'same';
	farApart: boolean;
	unusuallyLow: boolean;
	/** What a home of this size costs a month at the median, to the hundred. */
	atMedian: number;
	rent: number;
	size: number;
	/** The sizes that count as alike, and the rooms when those are compared. */
	sizes: [number, number];
	rooms: [number, number] | null;
	type: ComparedType;
	contract: Exclude<ContractType, 'unknown'>;
	/** The municipality the homes are in. */
	place: string;
};

/**
 * What tenants pay today in the municipality, all sizes of rented flats
 * together: no percent and no verdict comes from it.
 */
export type ScbRent = {
	/** This home's rent per m² and month, whole kronor. */
	perM2: number;
	median: number;
	/** SCB's margin of error, either way. */
	margin: number;
	year: number;
	contract: Exclude<ContractType, 'unknown'>;
};

/** What the page can say about a home that could be compared. */
export type RentAnswer =
	| RentComparison
	/** Not enough homes like it yet; `scb` where SCB's figure stands in. */
	| { state: 'few'; place: string; scb?: ScbRent }
	/** The comparison could not be read. */
	| { state: 'error' };

type Compared = Pick<
	Listing,
	'type' | 'contract_type' | 'municipality' | 'rent_sek' | 'size_m2' | 'rooms'
>;

type Row = {
	median_per_m2: number;
	low_per_m2: number;
	high_per_m2: number;
	homes: number;
};

/**
 * `null` for a home that cannot be compared at all (no size, rent, known
 * contract or municipality): the page says nothing about those.
 */
export function rentComparison(
	listing: Compared,
	row: Row | null | undefined,
	failed = false
): RentAnswer | null {
	const { type, contract_type: contract, municipality: place, rent_sek, size_m2 } = listing;
	if (!place || !rent_sek || !size_m2) return null;
	if (type === 'other' || contract === 'unknown') return null;
	if (failed) return { state: 'error' };
	const size = Number(size_m2);
	const perM2 = Math.round(rent_sek / size);
	if (!row) {
		// SCB counts flats and houses, not rooms.
		const figure = type === 'room' ? undefined : SCB_RENTS[place];
		if (!figure) return { state: 'few', place };
		const [median, margin] = figure;
		return { state: 'few', place, scb: { perM2, median, margin, year: SCB_RENT_YEAR, contract } };
	}

	const median = row.median_per_m2;
	const difference = Math.round((perM2 / median - 1) * 100);
	const rooms = listing.rooms === null ? null : Number(listing.rooms);
	return {
		state: 'compared',
		perM2,
		median,
		low: row.low_per_m2,
		high: row.high_per_m2,
		homes: row.homes,
		difference,
		verdict: Math.abs(difference) <= ABOUT_THE_SAME ? 'same' : difference > 0 ? 'above' : 'below',
		farApart: Math.abs(difference) >= FAR_APART,
		unusuallyLow: difference <= -UNUSUALLY_LOW,
		atMedian: Math.round((median * size) / 100) * 100,
		rent: rent_sek,
		size,
		// The database's own bounds, in whole square metres.
		sizes: [Math.ceil(size * 0.8), Math.floor(size * 1.25)],
		rooms: type === 'room' || rooms === null ? null : [Math.max(rooms - 0.5, 0), rooms + 0.5],
		type,
		contract,
		place
	};
}
