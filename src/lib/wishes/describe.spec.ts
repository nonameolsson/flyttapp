import { describe, expect, it } from 'vitest';
import { parseSearchForm } from '#lib/preferences.ts';
import {
	cleanDescription,
	describedSchema,
	describePrompt,
	fillsAnything,
	formValue,
	MAX_DESCRIPTION_CHARS,
	MAX_UNUSED,
	normalizeDescribed,
	parseWeightOverrides,
	type DescribedAnswer
} from './describe.ts';

const saved = { rent_min: 8000, rent_max: 10000, rooms_min: 2, rooms_max: 4 };

const noWeights = {
	price: null,
	size: null,
	freshness: null,
	condition: null,
	outdoor: null,
	distance: null,
	move_in: null,
	commute: null
};

function answer(overrides: Partial<DescribedAnswer> = {}): DescribedAnswer {
	return {
		rent_min: null,
		rent_max: null,
		over_budget_pct: null,
		include_utilities: null,
		radius_km: null,
		rooms_min: null,
		rooms_max: null,
		target_move_in: null,
		weights: noWeights,
		unused: [],
		...overrides
	};
}

describe('describedSchema', () => {
	it('has one weight per slider', () => {
		expect(Object.keys(describedSchema.shape.weights.shape)).toEqual(Object.keys(noWeights));
	});
});

describe('normalizeDescribed', () => {
	it('keeps only what the text set', () => {
		const described = normalizeDescribed(
			answer({
				rent_max: 9000,
				rooms_min: 2,
				target_move_in: '2027-03-01',
				weights: { ...noWeights, outdoor: 7, distance: 8 },
				unused: ['lugn']
			}),
			saved
		);
		expect(described).toEqual({
			search: { rent_max: 9000, rooms_min: 2, target_move_in: '2027-03-01' },
			weights: { weight_outdoor: 7, weight_distance: 8 },
			unused: ['lugn']
		});
		expect(fillsAnything(described)).toBe(true);
	});

	it('leaves out values the form would reject', () => {
		const described = normalizeDescribed(
			answer({
				rent_max: -5,
				over_budget_pct: 250,
				radius_km: 0.1,
				rooms_min: 0,
				target_move_in: '2027-02-30',
				weights: { ...noWeights, price: 12, size: -1 }
			}),
			saved
		);
		expect(described.search).toEqual({});
		expect(described.weights).toEqual({});
		expect(fillsAnything(described)).toBe(false);
	});

	it('rounds to what the form holds', () => {
		const described = normalizeDescribed(
			answer({
				rent_max: 8999.6,
				radius_km: 4.26,
				rooms_min: 2.4,
				weights: { ...noWeights, price: 7.6 }
			}),
			saved
		);
		expect(described.search).toEqual({ rent_max: 9000, radius_km: 4.3, rooms_min: 2 });
		expect(described.weights).toEqual({ weight_price: 8 });
	});

	it('turns a swapped range round', () => {
		const described = normalizeDescribed(
			answer({ rent_min: 9000, rent_max: 7000, rooms_min: 3, rooms_max: 2 }),
			saved
		);
		expect(described.search).toEqual({
			rent_min: 7000,
			rent_max: 9000,
			rooms_min: 2,
			rooms_max: 3
		});
	});

	it('moves the saved other end of a range when one end passes it', () => {
		expect(normalizeDescribed(answer({ rent_max: 6000, rooms_min: 5 }), saved).search).toEqual({
			rent_min: 6000,
			rent_max: 6000,
			rooms_min: 5,
			rooms_max: 5
		});
		expect(normalizeDescribed(answer({ rent_min: 12000, rooms_max: 1 }), saved).search).toEqual({
			rent_min: 12000,
			rent_max: 12000,
			rooms_min: 1,
			rooms_max: 1
		});
	});

	it('keeps include_utilities when it is false', () => {
		expect(normalizeDescribed(answer({ include_utilities: false }), saved).search).toEqual({
			include_utilities: false
		});
	});

	it('tidies and caps the notes about what could not be used', () => {
		const long = 'x'.repeat(400);
		const described = normalizeDescribed(
			answer({ unused: ['  husdjur   tillåtna ', '', long, 'a', 'b', 'c', 'd'] }),
			saved
		);
		expect(described.unused).toHaveLength(MAX_UNUSED);
		expect(described.unused[0]).toBe('husdjur tillåtna');
		expect(described.unused[1].length).toBeLessThanOrEqual(160);
		expect(described.unused[1].endsWith('…')).toBe(true);
	});

	it('gives values the wishes form accepts', () => {
		const described = normalizeDescribed(
			answer({
				rent_min: 7000,
				rent_max: 9000,
				over_budget_pct: 5,
				include_utilities: true,
				radius_km: 5,
				rooms_min: 2,
				rooms_max: 3,
				target_move_in: '2027-03-01'
			}),
			saved
		);
		const form = new FormData();
		for (const [field, value] of Object.entries(described.search)) {
			const text = formValue(field as keyof typeof described.search, value);
			if (text !== '') form.set(field, text);
		}
		expect(parseSearchForm(form)).toEqual({ ok: true, value: described.search });
	});
});

describe('cleanDescription', () => {
	it('trims the text and refuses empty or long text', () => {
		expect(cleanDescription('  en tvåa  ')).toEqual({ ok: true, text: 'en tvåa' });
		expect(cleanDescription('   ')).toEqual({ ok: false, reason: 'empty' });
		expect(cleanDescription('x'.repeat(MAX_DESCRIPTION_CHARS + 1))).toEqual({
			ok: false,
			reason: 'too_long'
		});
	});
});

describe('describePrompt', () => {
	it('holds today and the text, and nothing else about the member', () => {
		expect(describePrompt('en tvåa', '2026-12-21')).toBe(
			'Today is 2026-12-21.\n\n<description>\nen tvåa\n</description>'
		);
	});
});

describe('formValue', () => {
	it('gives checkboxes as on or empty, the rest as text', () => {
		expect(formValue('include_utilities', true)).toBe('on');
		expect(formValue('include_utilities', false)).toBe('');
		expect(formValue('rent_max', 9000)).toBe('9000');
		expect(formValue('target_move_in', null)).toBe('');
	});
});

describe('parseWeightOverrides', () => {
	it('reads the weights a form holds and ignores absent ones', () => {
		const form = new FormData();
		form.set('weight_outdoor', '7');
		form.set('weight_price', '0');
		form.set('rent_max', '9000');
		expect(parseWeightOverrides(form)).toEqual({ weight_outdoor: 7, weight_price: 0 });
		expect(parseWeightOverrides(new FormData())).toEqual({});
	});

	it('refuses a weight outside 0 to 10', () => {
		for (const raw of ['11', '-1', '5.5', 'mycket', '']) {
			const form = new FormData();
			form.set('weight_size', raw);
			expect(parseWeightOverrides(form)).toBeNull();
		}
	});
});
