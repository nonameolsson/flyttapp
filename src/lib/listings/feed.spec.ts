import { describe, expect, it } from 'vitest';
import {
	autoHidden,
	filtersFromUrl,
	filtersToUrl,
	groupSaved,
	hasFilters,
	listingView,
	newSince,
	NO_FILTERS,
	parseNewIds,
	savedGroup,
	verdict
} from './feed.ts';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';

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
			new URLSearchParams('view=saved&source=qasa&type=castle&hidden=1')
		);
		expect(filters).toEqual({ view: 'saved', source: 'qasa', type: '', showHidden: true });
		expect(hasFilters(filters)).toBe(true);
		expect(hasFilters({ ...NO_FILTERS, view: 'saved' })).toBe(false);
		expect(filtersFromUrl(new URLSearchParams('view=castle')).view).toBe('all');
		expect(filtersFromUrl(new URLSearchParams('view=not-interested')).view).toBe('not_interested');
	});

	it('writes filters and keeps other parameters', () => {
		const params = filtersToUrl(new URLSearchParams(`new=${ID_A}&view=saved`), {
			...NO_FILTERS,
			view: 'all',
			type: 'house'
		});
		expect(params.toString()).toBe(`new=${ID_A}&type=house`);
		expect(
			filtersToUrl(new URLSearchParams(), { ...NO_FILTERS, view: 'not_interested' }).toString()
		).toBe('view=not-interested');
	});
});

describe('views', () => {
	it('puts hidden listings under hidden, acted-on ones under saved', () => {
		expect(listingView({ status: 'new', notInterested: false })).toBeNull();
		expect(listingView({ status: 'applied', notInterested: false })).toBe('saved');
		expect(listingView({ status: 'saved', notInterested: true })).toBe('not_interested');
	});

	it('maps every status after "new" to a saved group', () => {
		expect(savedGroup('new')).toBeNull();
		expect(savedGroup('viewing_booked')).toBe('viewing');
		expect(savedGroup('signed')).toBe('closed');
		expect(savedGroup('declined')).toBe('closed');
	});

	it('groups saved listings by stage, viewings soonest first', () => {
		const item = (id: string, status: ListingStatusName, viewingAt: string | null = null) => ({
			id,
			listing: { status, viewingAt }
		});
		const groups = groupSaved([
			item('a', 'saved'),
			item('b', 'viewing_booked', null),
			item('c', 'rejected'),
			item('d', 'viewing_booked', '2027-01-12T13:00:00Z'),
			item('e', 'viewing_booked', '2027-01-10T13:00:00Z'),
			item('f', 'saved')
		]);
		expect(groups.map((g) => [g.group, g.items.map((i) => i.id)])).toEqual([
			['viewing', ['e', 'd', 'b']],
			['saved', ['a', 'f']],
			['closed', ['c']]
		]);
	});
});
