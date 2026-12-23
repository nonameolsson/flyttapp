import { describe, expect, it } from 'vitest';
import {
	assumedIncluded,
	costSettings,
	DEFAULT_COSTS,
	type MoveInListing,
	detectDeposit,
	detectIncluded,
	monthlyCost,
	moveInCost,
	parseCostForm,
	combinedIncome,
	incomeRatio,
	incomeStanding,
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
		// 8000 + 60 × 10 + 350
		expect(cost.total).toBe(8950);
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
		// 8000 + 1000 + 1000 + 200 + 350
		expect(cost.total).toBe(10550);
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

describe('income beside the rent', () => {
	it('sums the incomes that are filled in', () => {
		expect(combinedIncome([30000, 15000])).toBe(45000);
		expect(combinedIncome([30000, null])).toBe(30000);
		expect(combinedIncome([null, null])).toBeNull();
		expect(combinedIncome([])).toBeNull();
	});

	it('says how many times the rent the income is, to one decimal', () => {
		expect(incomeRatio(30000, 10000)).toBe(3);
		expect(incomeRatio(30000, 11500)).toBe(2.6);
		expect(incomeRatio(8000, 10000)).toBe(0.8);
	});

	it('says nothing without an income or a rent', () => {
		expect(incomeRatio(null, 10000)).toBeNull();
		expect(incomeRatio(30000, null)).toBeNull();
		expect(incomeRatio(30000, 0)).toBeNull();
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
			move_in_deposit_months: '0',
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
				move_in_deposit_months: 0
			}
		});
	});

	it('reads only the fields a form sends', () => {
		const deposit = new FormData();
		deposit.set('move_in_deposit_months', '1,5');
		expect(parseCostForm(deposit)).toEqual({ ok: true, value: { move_in_deposit_months: 1.5 } });
		expect(parseCostForm(new FormData())).toEqual({ ok: true, value: {} });
	});

	it('refuses empty, negative and out-of-range values', () => {
		expect(parseCostForm(form({ cost_water_month: '', cost_internet_month: '-5' }))).toEqual({
			ok: false,
			errors: { cost_water_month: true, cost_internet_month: true }
		});
		expect(parseCostForm(form({ cost_water_month: '12.5' })).ok).toBe(false);
	});
});

describe('detectDeposit', () => {
	it('says nothing without a deposit', () => {
		expect(detectDeposit('Ljus trea med balkong.')).toBeNull();
		expect(detectDeposit(null)).toBeNull();
	});

	it('reads that there is none', () => {
		expect(detectDeposit('Ingen deposition krävs.')).toEqual({ kind: 'none' });
		expect(detectDeposit('Deposition: nej')).toEqual({ kind: 'none' });
		expect(detectDeposit('No deposit needed.')).toEqual({ kind: 'none' });
	});

	it('reads a number of monthly rents', () => {
		expect(detectDeposit('Deposition motsvarande 2 månadshyror.')).toEqual({
			kind: 'months',
			months: 2
		});
		expect(detectDeposit('Deposition på tre hyror betalas vid kontraktet.')).toEqual({
			kind: 'months',
			months: 3
		});
		expect(detectDeposit('Vi tar 1 månadshyra i deposition.')).toEqual({
			kind: 'months',
			months: 1
		});
		expect(detectDeposit("Deposit: two months' rent.")).toEqual({ kind: 'months', months: 2 });
	});

	it('reads an amount', () => {
		expect(detectDeposit('Deposition: 15 000 kr')).toEqual({ kind: 'amount', amount: 15000 });
		expect(detectDeposit('Depositionen är 12.000:- och betalas innan.')).toEqual({
			kind: 'amount',
			amount: 12000
		});
		expect(detectDeposit('Deposit of SEK 9,500.')).toEqual({ kind: 'amount', amount: 9500 });
	});

	it('ignores a size after the word', () => {
		expect(detectDeposit('Deposition enligt avtal, 55 m² stor.')).toBeNull();
	});
});

describe('moveInCost', () => {
	const base: MoveInListing = {
		rent_sek: 8000,
		utilities_sek: null,
		deposit: null,
		contract_type: 'first_hand',
		sources: []
	};

	it('is the first rent, with no deposit when nothing says so', () => {
		const cost = moveInCost(base, DEFAULT_COSTS)!;
		expect(cost.lines).toEqual([
			{ item: 'first_rent', amount: 8000, basis: 'first_rent' },
			{ item: 'deposit', amount: 0, basis: 'not_stated' }
		]);
		expect(cost.total).toBe(8000);
		expect(cost.refundable).toBe(0);
	});

	it('leaves the deposit open for a sublet that does not mention one, except at Qasa', () => {
		const open = (over: Partial<MoveInListing>, settings = DEFAULT_COSTS) =>
			moveInCost({ ...base, ...over }, settings)!.incomplete;
		expect(open({})).toBe(false);
		expect(open({ contract_type: 'second_hand' })).toBe(true);
		expect(open({ contract_type: 'unknown', sources: [{ source: 'facebook' }] })).toBe(true);
		expect(open({ contract_type: 'second_hand', sources: [{ source: 'qasa' }] })).toBe(false);
		expect(open({ contract_type: 'second_hand', deposit: { kind: 'none' } })).toBe(false);
		expect(open({ contract_type: 'second_hand' }, { ...DEFAULT_COSTS, depositMonths: 2 })).toBe(
			false
		);
	});

	it('uses the deposit the listing states', () => {
		const months = moveInCost(
			{ ...base, utilities_sek: 300, deposit: { kind: 'months', months: 2 } },
			DEFAULT_COSTS
		)!;
		expect(months.lines[0]).toEqual({ item: 'first_rent', amount: 8300, basis: 'first_rent' });
		expect(months.lines[1]).toEqual({ item: 'deposit', amount: 16000, basis: 'stated', months: 2 });
		expect(months.total).toBe(8300 + 16000);
		expect(months.refundable).toBe(16000);
		expect(months.incomplete).toBe(false);

		const amount = moveInCost(
			{ ...base, deposit: { kind: 'amount', amount: 10000 } },
			DEFAULT_COSTS
		)!;
		expect(amount.lines[1]).toEqual({ item: 'deposit', amount: 10000, basis: 'stated' });
	});

	it("falls back to the household's usual deposit, but not when the listing says none", () => {
		const settings = { ...DEFAULT_COSTS, depositMonths: 1.5 };
		expect(moveInCost(base, settings)!.lines).toEqual([
			{ item: 'first_rent', amount: 8000, basis: 'first_rent' },
			{ item: 'deposit', amount: 12000, basis: 'estimate', months: 1.5 }
		]);
		expect(moveInCost({ ...base, deposit: { kind: 'none' } }, settings)!.lines[1]).toEqual({
			item: 'deposit',
			amount: 0,
			basis: 'none'
		});
	});

	it('cannot be worked out without a rent', () => {
		expect(moveInCost({ ...base, rent_sek: null }, DEFAULT_COSTS)).toBeNull();
	});
});

describe('incomeStanding', () => {
	const members = ['anna', 'bo'];
	const standing = (income: number | null, filledIn: string[] | null, reader = 'anna') =>
		incomeStanding({ income, filledIn }, members, reader);

	it('knows every income', () => {
		expect(standing(50000, ['anna', 'bo']).state).toBe('known');
	});

	it('says whose income is lacking', () => {
		expect(standing(30000, ['anna'])).toEqual({ state: 'partial', fillIn: 'bo' });
		expect(standing(30000, ['anna'], 'bo')).toEqual({ state: 'partial', fillIn: 'bo' });
	});

	it('asks for the reader’s own when none is filled in', () => {
		expect(standing(null, [], 'bo')).toEqual({ state: 'missing', fillIn: 'bo' });
	});

	it('does not call a failed read a missing income', () => {
		expect(standing(null, null).state).toBe('failed');
	});
});
