import { describe, expect, it } from 'vitest';
import {
	assumedIncluded,
	costSettings,
	DEFAULT_COSTS,
	detectIncluded,
	monthlyCost,
	parseCostForm,
	rentCheck,
	rentLimit,
	type CostListing
} from './costs.ts';

const NONE = { electricity: null, heating: null, water: null, internet: null };

function listing(overrides: Partial<CostListing> = {}): CostListing {
	return {
		rent_sek: 8000,
		utilities_sek: null,
		size_m2: 60,
		type: 'apartment',
		included: NONE,
		...overrides
	};
}

describe('detectIncluded', () => {
	it('says nothing for text without cost words', () => {
		expect(detectIncluded('Ljus trea med balkong.')).toEqual(NONE);
		expect(detectIncluded(null)).toEqual(NONE);
	});

	it('reads a list followed by "ingår"', () => {
		expect(detectIncluded('Värme, vatten och el ingår i hyran.')).toEqual({
			electricity: true,
			heating: true,
			water: true,
			internet: null
		});
	});

	it('reads included and extra costs in one sentence', () => {
		expect(detectIncluded('Värme ingår, el tillkommer.')).toMatchObject({
			heating: true,
			electricity: false
		});
		expect(detectIncluded('Hyra 8 000 kr inkl. värme och vatten, exkl. el')).toMatchObject({
			heating: true,
			water: true,
			electricity: false
		});
	});

	it('reads negations', () => {
		expect(detectIncluded('Bredband ingår ej.')).toMatchObject({ internet: false });
		expect(detectIncluded('Hushållsel ingår inte')).toMatchObject({ electricity: false });
		expect(detectIncluded('Elen betalas separat.')).toMatchObject({ electricity: false });
		expect(detectIncluded('Hyresgästen tecknar eget elavtal.')).toMatchObject({
			electricity: false
		});
	});

	it('reads internet words and English', () => {
		expect(detectIncluded('Fiber och wifi ingår.')).toMatchObject({ internet: true });
		expect(detectIncluded('Rent including electricity and wifi.')).toMatchObject({
			electricity: true,
			internet: true
		});
	});

	it('does not take "el" out of other words', () => {
		expect(detectIncluded('Nära hotell och kabel-tv ingår.')).toMatchObject({
			electricity: null
		});
	});

	it('keeps a statement to its own sentence', () => {
		expect(detectIncluded('Fin utsikt över vattnet. Kabel-tv ingår.')).toMatchObject({
			water: null
		});
	});
});

describe('assumedIncluded', () => {
	it('assumes heating and water in a flat, nothing in a house', () => {
		expect(assumedIncluded('apartment')).toEqual({
			electricity: false,
			heating: true,
			water: true,
			internet: false
		});
		expect(Object.values(assumedIncluded('house')).some(Boolean)).toBe(false);
	});
});

describe('monthlyCost', () => {
	it('adds electricity and internet to a flat by default', () => {
		const cost = monthlyCost(listing(), DEFAULT_COSTS)!;
		// 8000 + 60 × 7 + 350
		expect(cost.total).toBe(8770);
		expect(cost.incomplete).toBe(false);
		expect(cost.lines.find((l) => l.item === 'heating')).toEqual({
			item: 'heating',
			amount: 0,
			basis: 'assumed_included'
		});
	});

	it('follows what the listing says, and adds stated fees and other costs', () => {
		const cost = monthlyCost(
			listing({
				utilities_sek: 300,
				included: { electricity: true, heating: false, water: null, internet: true }
			}),
			{ ...DEFAULT_COSTS, otherMonth: 150 }
		)!;
		// 8000 + 300 fees + 60 × 10 heating + 150 other
		expect(cost.total).toBe(9050);
		expect(cost.lines.map((l) => [l.item, l.basis])).toEqual([
			['fees', 'stated'],
			['electricity', 'included'],
			['heating', 'estimate'],
			['water', 'assumed_included'],
			['internet', 'included'],
			['other', 'estimate']
		]);
	});

	it('estimates everything for a house', () => {
		const cost = monthlyCost(listing({ type: 'house', size_m2: 100 }), DEFAULT_COSTS)!;
		// 8000 + 700 + 1000 + 200 + 350
		expect(cost.total).toBe(10250);
	});

	it('marks the total incomplete without a size', () => {
		const cost = monthlyCost(listing({ size_m2: null }), DEFAULT_COSTS)!;
		expect(cost.incomplete).toBe(true);
		expect(cost.total).toBe(8350);
	});

	it('is null without a rent', () => {
		expect(monthlyCost(listing({ rent_sek: null }), DEFAULT_COSTS)).toBeNull();
	});
});

describe('costSettings', () => {
	it('uses the defaults for columns that are missing', () => {
		expect(costSettings({})).toEqual(DEFAULT_COSTS);
	});

	it('reads numbers sent as text', () => {
		expect(
			costSettings({ cost_electricity_per_m2: '8.5' as unknown as number }).electricityPerM2
		).toBe(8.5);
	});
});

describe('rent to income', () => {
	it('sums the incomes that are filled in and divides by the multiple', () => {
		expect(rentLimit([30000, 15000], 3)).toBe(15000);
		expect(rentLimit([30000, null], 3)).toBe(10000);
		expect(rentLimit([null, null], 3)).toBeNull();
		expect(rentLimit([], 3)).toBeNull();
	});

	it('says within, close or over', () => {
		expect(rentCheck(10000, 10000)).toBe('within');
		expect(rentCheck(10900, 10000)).toBe('close');
		expect(rentCheck(11500, 10000)).toBe('over');
		expect(rentCheck(null, 10000)).toBeNull();
		expect(rentCheck(9000, null)).toBeNull();
	});
});

describe('parseCostForm', () => {
	function form(values: Record<string, string>) {
		const data = new FormData();
		const all = {
			cost_electricity_per_m2: '7',
			cost_heating_per_m2: '10',
			cost_water_month: '200',
			cost_internet_month: '350',
			cost_other_month: '0',
			income_multiple: '3',
			...values
		};
		for (const [key, value] of Object.entries(all)) data.set(key, value);
		return data;
	}

	it('reads decimals with a comma and amounts with spaces', () => {
		expect(
			parseCostForm(form({ cost_electricity_per_m2: '8,5', cost_other_month: '1 200' }))
		).toEqual({
			ok: true,
			value: {
				cost_electricity_per_m2: 8.5,
				cost_heating_per_m2: 10,
				cost_water_month: 200,
				cost_internet_month: 350,
				cost_other_month: 1200,
				income_multiple: 3
			}
		});
	});

	it('refuses empty, negative and out-of-range values', () => {
		expect(
			parseCostForm(
				form({ cost_water_month: '', cost_internet_month: '-5', income_multiple: '0.5' })
			)
		).toEqual({
			ok: false,
			errors: { cost_water_month: true, cost_internet_month: true, income_multiple: true }
		});
		expect(parseCostForm(form({ cost_water_month: '12.5' })).ok).toBe(false);
	});
});
