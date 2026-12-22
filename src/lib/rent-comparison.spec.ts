import { describe, expect, it } from 'vitest';
import { rentComparison } from './rent-comparison.ts';

const listing = {
	type: 'apartment',
	contract_type: 'second_hand',
	municipality: 'Simrishamn',
	rent_sek: 7670,
	size_m2: 65
} as const;
const row = { median_per_m2: 105, homes: 23 };

describe('rentComparison', () => {
	it('puts the home’s rent per m² beside the median', () => {
		expect(rentComparison(listing, row)).toEqual({
			perM2: 118,
			median: 105,
			homes: 23,
			type: 'apartment',
			contract: 'second_hand',
			place: 'Simrishamn'
		});
	});

	it('says nothing when the database found too few homes', () => {
		expect(rentComparison(listing, undefined)).toBeNull();
		expect(rentComparison(listing, null)).toBeNull();
	});

	it('says nothing when the listing lacks what it takes', () => {
		for (const missing of [
			{ rent_sek: null },
			{ rent_sek: 0 },
			{ size_m2: null },
			{ size_m2: 0 },
			{ municipality: null },
			{ contract_type: 'unknown' as const },
			{ type: 'other' as const }
		]) {
			expect(rentComparison({ ...listing, ...missing }, row)).toBeNull();
		}
	});
});
