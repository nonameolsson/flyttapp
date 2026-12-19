import { describe, expect, it } from 'vitest';
import {
	autoHidden,
	filtersFromUrl,
	filtersToUrl,
	hasFilters,
	newSince,
	NO_FILTERS,
	parseNewIds,
	verdict
} from './feed.ts';

const ID_A = '00000000-0000-4000-8000-000000000001';
const ID_B = '00000000-0000-4000-8000-000000000002';

describe('autoHidden', () => {
	it('hides listings nobody has acted on', () => {
		expect(autoHidden('new', { hidden: 'too_far' })).toBe('too_far');
	});

	it('never hides a listing the household acted on', () => {
		expect(autoHidden('applied', { hidden: 'too_far' })).toBeNull();
		expect(autoHidden('saved', { hidden: 'over_budget' })).toBeNull();
	});
});

describe('verdict', () => {
	const strong = { score: 90, hidden: null, overBudget: false };

	it('stamps a strong match at or above the alert threshold', () => {
		expect(verdict(strong, 70)).toBe('strong_match');
		expect(verdict({ ...strong, score: 70 }, 70)).toBe('strong_match');
		expect(verdict({ ...strong, score: 69 }, 70)).toBeNull();
	});

	it('lets a warning win over a strong match', () => {
		expect(verdict({ ...strong, overBudget: true }, 70)).toBe('over_budget');
		expect(verdict({ ...strong, overBudget: true, hidden: 'over_budget' }, 70)).toBe(
			'hidden_over_budget'
		);
		expect(verdict({ ...strong, hidden: 'too_far' }, 70)).toBe('too_far');
	});
});

describe('newSince', () => {
	const now = new Date('2026-12-19T12:00:00Z');

	it('uses the previous visit', () => {
		expect(newSince('2026-12-18T08:00:00.000Z', now)).toBe('2026-12-18T08:00:00.000Z');
	});

	it('reaches a day back on the first visit', () => {
		expect(newSince(null, now)).toBe('2026-12-18T12:00:00.000Z');
		expect(newSince('not a date', now)).toBe('2026-12-18T12:00:00.000Z');
	});
});

describe('parseNewIds', () => {
	it('keeps listing ids and drops anything else', () => {
		expect([...parseNewIds(`${ID_A}, ${ID_B},nope`)]).toEqual([ID_A, ID_B]);
		expect(parseNewIds(null).size).toBe(0);
	});
});

describe('filters in the URL', () => {
	it('reads known values and ignores unknown ones', () => {
		const filters = filtersFromUrl(
			new URLSearchParams('source=qasa&type=castle&status=applied&hidden=1')
		);
		expect(filters).toEqual({
			source: 'qasa',
			type: '',
			status: 'applied',
			showHidden: true,
			showNotInterested: false
		});
		expect(hasFilters(filters)).toBe(true);
		expect(hasFilters(NO_FILTERS)).toBe(false);
	});

	it('writes filters and keeps other parameters', () => {
		const params = filtersToUrl(new URLSearchParams(`new=${ID_A}&status=saved`), {
			...NO_FILTERS,
			type: 'house'
		});
		expect(params.toString()).toBe(`new=${ID_A}&type=house`);
	});
});
