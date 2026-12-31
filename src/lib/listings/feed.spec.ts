import { describe, expect, it } from 'vitest';
import {
	autoHidden,
	changedWeights,
	closing,
	compareFeedItems,
	filtersFromUrl,
	filtersToUrl,
	groupSaved,
	hasFilters,
	listingView,
	inFeedView,
	newSince,
	NO_FILTERS,
	panelFilterCount,
	parseIds,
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

	it('never hides on the distance from a looked-up position', () => {
		expect(autoHidden('new', { hidden: 'too_far' }, true)).toBeNull();
		expect(autoHidden('new', { hidden: 'over_budget' }, true)).toBe('over_budget');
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

	it('reaches at least a day back after a recent visit', () => {
		expect(newSince('2026-12-19T11:30:00.000Z', now)).toBe('2026-12-18T12:00:00.000Z');
	});

	it('reaches a day back on the first visit', () => {
		expect(newSince(null, now)).toBe('2026-12-18T12:00:00.000Z');
		expect(newSince('not a date', now)).toBe('2026-12-18T12:00:00.000Z');
	});
});

describe('changedWeights', () => {
	it('counts the weights that differ from where everyone starts', () => {
		const start = {
			weight_price: 5,
			weight_size: 5,
			weight_freshness: 5,
			weight_condition: 5,
			weight_outdoor: 5,
			weight_distance: 5,
			weight_move_in: 5,
			weight_commute: 0
		};
		expect(changedWeights(start)).toBe(0);
		expect(changedWeights({ ...start, weight_price: 10, weight_commute: 3 })).toBe(2);
	});
});

describe('compareFeedItems', () => {
	const item = (
		id: string,
		first_seen_at: string,
		score: number,
		status: ListingStatusName = 'new'
	) => ({
		listing: { id, first_seen_at, status },
		result: { score }
	});
	const old = item(ID_A, '2026-12-10T08:00:00+00:00', 90);
	const fresh = item(ID_B, '2026-12-19T08:00:00+00:00', 40);
	const twin = item('twin', '2026-12-19T08:00:00+00:00', 60);

	it('puts listings from the alert first, then by score', () => {
		const sorted = [fresh, old, twin].sort(compareFeedItems(new Set()));
		expect(sorted.map((i) => i.listing.id)).toEqual([ID_A, 'twin', ID_B]);
		const pinned = [fresh, twin, old].sort(compareFeedItems(new Set([ID_B])));
		expect(pinned.map((i) => i.listing.id)).toEqual([ID_B, ID_A, 'twin']);
	});

	it('puts homes that ended last, whatever their score', () => {
		const no = item('no', '2026-12-10T08:00:00+00:00', 99, 'rejected');
		const applied = item('applied', '2026-12-10T08:00:00+00:00', 95, 'applied');
		const sorted = [no, fresh, applied, old].sort(compareFeedItems(new Set()));
		expect(sorted.map((i) => i.listing.id)).toEqual(['applied', ID_A, ID_B, 'no']);
	});
});

describe('closing', () => {
	it('is soon within a week, later after that', () => {
		expect(closing('new', 0)).toBe('soon');
		expect(closing('saved', 7)).toBe('soon');
		expect(closing('new', 8)).toBe('later');
	});

	it('says nothing without a day, after it, or once the household has applied', () => {
		expect(closing('new', null)).toBeNull();
		expect(closing('new', -1)).toBeNull();
		expect(closing('applied', 1)).toBeNull();
	});
});

describe('panelFilterCount', () => {
	it('counts the source, the type and the furniture', () => {
		expect(panelFilterCount(NO_FILTERS)).toBe(0);
		expect(panelFilterCount({ source: 'qasa', type: '', furniture: false })).toBe(1);
		expect(panelFilterCount({ source: 'qasa', type: 'house', furniture: true })).toBe(3);
	});
});

describe('parseIds', () => {
	it('keeps listing ids up to the limit and drops anything else', () => {
		expect([...parseIds(`${ID_A}, nope,${ID_B},${ID_A}`, 10)]).toEqual([ID_A, ID_B]);
		expect(parseIds(`${ID_A},${ID_B}`, 1).size).toBe(1);
		expect(parseIds(null, 10).size).toBe(0);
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
		expect(filters).toEqual({
			view: 'saved',
			layout: 'list',
			source: 'qasa',
			type: '',
			furniture: false,
			showHidden: true,
			noPosition: false,
			onlyNew: false,
			selected: ''
		});
		expect(hasFilters(filters)).toBe(true);
		expect(hasFilters({ ...filters, ...NO_FILTERS })).toBe(false);
		expect(filtersFromUrl(new URLSearchParams('view=castle')).view).toBe('all');
		expect(filtersFromUrl(new URLSearchParams('view=not-interested')).view).toBe('not_interested');
	});

	it('writes filters and keeps other parameters', () => {
		const params = filtersToUrl(new URLSearchParams(`new=${ID_A}&view=saved`), {
			...NO_FILTERS,
			view: 'all',
			layout: 'list',
			selected: '',
			type: 'house'
		});
		expect(params.toString()).toBe(`new=${ID_A}&type=house`);
		expect(
			filtersToUrl(new URLSearchParams(), {
				...NO_FILTERS,
				view: 'not_interested',
				layout: 'list',
				selected: ''
			}).toString()
		).toBe('view=not-interested');
	});

	it('keeps the map layout and its selected listing in the URL', () => {
		const filters = filtersFromUrl(new URLSearchParams(`layout=map&selected=${ID_A}`));
		expect(filters.layout).toBe('map');
		expect(filters.selected).toBe(ID_A);
		expect(filtersToUrl(new URLSearchParams(), filters).toString()).toBe(
			`layout=map&selected=${ID_A}`
		);
		// The list is the default, so it stays out of the URL, and so does a
		// selection nobody can see there.
		expect(filtersToUrl(new URLSearchParams(), { ...filters, layout: 'list' }).toString()).toBe('');
		// Neither the layout nor the selection narrows the feed.
		expect(hasFilters(filters)).toBe(false);
	});

	it('ignores unknown layouts and selections that are not listing ids', () => {
		const filters = filtersFromUrl(new URLSearchParams('layout=globe&selected=nope'));
		expect(filters.layout).toBe('list');
		expect(filters.selected).toBe('');
	});

	it('filters to the listings without a position', () => {
		const filters = filtersFromUrl(new URLSearchParams('position=none'));
		expect(filters.noPosition).toBe(true);
		expect(hasFilters(filters)).toBe(true);
		expect(filtersToUrl(new URLSearchParams(), filters).toString()).toBe('position=none');
		expect(filtersFromUrl(new URLSearchParams('position=any')).noPosition).toBe(false);
	});

	it('filters to the homes where the furniture seems to have room', () => {
		const filters = filtersFromUrl(new URLSearchParams('furniture=room'));
		expect(filters.furniture).toBe(true);
		expect(hasFilters(filters)).toBe(true);
		expect(filtersToUrl(new URLSearchParams(), filters).toString()).toBe('furniture=room');
		expect(filtersFromUrl(new URLSearchParams('furniture=1')).furniture).toBe(false);
	});

	it('filters to new listings, without touching the alert ids', () => {
		const filters = filtersFromUrl(new URLSearchParams(`new=${ID_A}&show=new`));
		expect(filters.onlyNew).toBe(true);
		expect(hasFilters(filters)).toBe(true);
		expect(filtersToUrl(new URLSearchParams(`new=${ID_A}`), filters).toString()).toBe(
			`new=${ID_A}&show=new`
		);
		expect(hasFilters({ ...filters, ...NO_FILTERS })).toBe(false);
	});

	it('leaves the order in the URL to the search', () => {
		const filters = filtersFromUrl(new URLSearchParams('sort=newest'));
		expect(hasFilters(filters)).toBe(false);
		expect(filtersToUrl(new URLSearchParams('sort=newest'), filters).toString()).toBe(
			'sort=newest'
		);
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

	it('puts the offer to answer first in time at the top, and passed days last', () => {
		const item = (id: string, answerBy: string | null) => ({
			id,
			listing: { status: 'offered' as const, viewingAt: null, answerBy }
		});
		const [group] = groupSaved(
			[
				item('passed', '2027-01-02'),
				item('a', null),
				item('b', '2027-01-20'),
				item('c', '2027-01-14')
			],
			'2027-01-14'
		);
		expect(group.items.map((i) => i.id)).toEqual(['c', 'b', 'a', 'passed']);
	});

	it('groups saved listings by stage, viewings soonest first', () => {
		const item = (id: string, status: ListingStatusName, viewingAt: string | null = null) => ({
			id,
			listing: { status, viewingAt, answerBy: null as string | null }
		});
		const homes = [
			item('a', 'saved'),
			item('b', 'viewing_booked', null),
			item('c', 'rejected'),
			item('d', 'viewing_booked', '2027-01-12T13:00:00Z'),
			item('e', 'viewing_booked', '2027-01-10T13:00:00Z'),
			item('f', 'saved')
		];
		const groups = groupSaved(homes, '2027-01-10');
		expect(groups.map((g) => [g.group, g.items.map((i) => i.id)])).toEqual([
			['viewing', ['e', 'd', 'b']],
			['saved', ['a', 'f']],
			['closed', ['c']]
		]);
	});
});

describe('inFeedView', () => {
	const gone = { notInterested: false, removed_at: '2026-12-20T10:00:00Z' };

	it('keeps a followed home whose ad is gone in the saved view only', () => {
		expect(inFeedView({ ...gone, status: 'offered' }, 'saved')).toBe(true);
		expect(inFeedView({ ...gone, status: 'offered' }, 'all')).toBe(false);
	});

	it('lists it nowhere once it is taken out of the saved view', () => {
		expect(inFeedView({ ...gone, status: 'new' }, 'saved')).toBe(false);
		expect(inFeedView({ ...gone, status: 'new' }, 'all')).toBe(false);
	});

	it('lists a home with its ad up among all homes', () => {
		expect(inFeedView({ status: 'applied', notInterested: false }, 'all')).toBe(true);
		expect(inFeedView({ status: 'applied', notInterested: true }, 'all')).toBe(false);
	});
});
