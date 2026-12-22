import type { ContractType, Listing, ListingType } from '#lib/supabase/database.types.ts';

/**
 * How a home's rent compares with similar homes (spec 7.2): rent per m² beside
 * the median the database works out (`rent_comparison()`), which only answers
 * when there are enough homes to compare with. Never part of the score.
 */

/** The listing types that are compared, each with its own kind only. */
export type ComparedType = Exclude<ListingType, 'other'>;

export type RentComparison = {
	/** This home's rent per m² and month, whole kronor. */
	perM2: number;
	/** The median of the homes like it. */
	median: number;
	/** How many homes the median rests on. */
	homes: number;
	type: ComparedType;
	contract: Exclude<ContractType, 'unknown'>;
	/** The municipality the homes are in. */
	place: string;
};

type Compared = Pick<Listing, 'type' | 'contract_type' | 'municipality' | 'rent_sek' | 'size_m2'>;

export function rentComparison(
	listing: Compared,
	row: { median_per_m2: number; homes: number } | null | undefined
): RentComparison | null {
	const { type, contract_type: contract, municipality: place, rent_sek, size_m2 } = listing;
	if (!row || !place || !rent_sek || !size_m2) return null;
	if (type === 'other' || contract === 'unknown') return null;
	return {
		perM2: Math.round(rent_sek / size_m2),
		median: row.median_per_m2,
		homes: row.homes,
		type,
		contract,
		place
	};
}
