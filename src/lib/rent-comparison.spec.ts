import { describe, expect, it } from 'vitest';
import { rentComparison } from './rent-comparison.ts';
import { SCB_RENT_YEAR, SCB_RENTS, SCB_WITHOUT_RENT } from './rent-scb.ts';

const listing = {
	type: 'apartment',
	contract_type: 'second_hand',
	municipality: 'Simrishamn',
	rent_sek: 7670,
	size_m2: 65,
	rooms: 3
} as const;
const row = { median_per_m2: 105, low_per_m2: 92, high_per_m2: 118, homes: 23 };

function compared(changes: Partial<Record<keyof typeof listing, unknown>> = {}) {
	const answer = rentComparison({ ...listing, ...changes } as typeof listing, row);
	if (answer?.state !== 'compared') throw new Error('not compared');
	return answer;
}

describe('rentComparison', () => {
	it('puts the home’s rent per m² beside the median', () => {
		expect(compared()).toEqual({
			state: 'compared',
			perM2: 118,
			median: 105,
			low: 92,
			high: 118,
			homes: 23,
			difference: 12,
			verdict: 'above',
			farApart: false,
			unusuallyLow: false,
			atMedian: 6800,
			rent: 7670,
			size: 65,
			sizes: [52, 81],
			rooms: [2.5, 3.5],
			type: 'apartment',
			contract: 'second_hand',
			place: 'Simrishamn'
		});
	});

	it('calls a rent within ten percent the same', () => {
		// 115 per m² is 10 % over the median, 95 is 10 % under.
		expect(compared({ rent_sek: 115 * 65 }).verdict).toBe('same');
		expect(compared({ rent_sek: 95 * 65 }).verdict).toBe('same');
		expect(compared({ rent_sek: 93 * 65 }).verdict).toBe('below');
	});

	it('marks a rent a quarter away, and warns from 30 % below', () => {
		expect(compared({ rent_sek: 132 * 65 }).farApart).toBe(true);
		expect(compared({ rent_sek: 79 * 65 })).toMatchObject({
			farApart: true,
			unusuallyLow: false
		});
		expect(compared({ rent_sek: 74 * 65 })).toMatchObject({
			difference: -30,
			unusuallyLow: true
		});
	});

	it('leaves rooms out of a room’s comparison and of one without a count', () => {
		expect(compared({ type: 'room' }).rooms).toBeNull();
		expect(compared({ rooms: null }).rooms).toBeNull();
	});

	it('stands SCB’s figure in when there are too few homes', () => {
		const [median, margin] = SCB_RENTS.Simrishamn;
		const few = {
			state: 'few',
			place: 'Simrishamn',
			scb: { perM2: 118, median, margin, year: SCB_RENT_YEAR, contract: 'second_hand' }
		};
		// Nothing more: no percent and no verdict comes from this figure.
		expect(rentComparison(listing, undefined)).toEqual(few);
		expect(rentComparison(listing, null)).toEqual(few);
		expect(rentComparison({ ...listing, type: 'house' }, null)).toEqual(few);
	});

	it('says only that there are too few where SCB’s figure does not fit', () => {
		expect(rentComparison({ ...listing, type: 'room' }, null)).toEqual({
			state: 'few',
			place: 'Simrishamn'
		});
		for (const municipality of [...SCB_WITHOUT_RENT, 'Ingenstans']) {
			expect(rentComparison({ ...listing, municipality }, null)).toEqual({
				state: 'few',
				place: municipality
			});
		}
	});

	it('says when the read failed', () => {
		expect(rentComparison(listing, undefined, true)).toEqual({ state: 'error' });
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
			expect(rentComparison({ ...listing, ...missing }, undefined, true)).toBeNull();
		}
	});
});
