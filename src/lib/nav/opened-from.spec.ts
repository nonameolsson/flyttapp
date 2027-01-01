import { describe, expect, it } from 'vitest';
import {
	historyIndex,
	isStepUp,
	openerAt,
	trailAt,
	withOpened,
	type Opener
} from './opened-from.ts';

const opener = (path: string): Opener => ({ path, name: path, y: 0, steps: 1 });
const [feed, home, costs] = ['/', '/listings/a', '/finances/summary'].map(opener);

describe('withOpened', () => {
	const two = withOpened(withOpened({}, 5, '/listings/a', feed), 6, '/finances/summary', home);

	it('keeps the steps behind the page', () => {
		expect(two).toEqual({
			5: { ...feed, on: '/listings/a' },
			6: { ...home, on: '/finances/summary' }
		});
	});

	it('forgets the pages that lay ahead, as the browser does', () => {
		expect(Object.keys(withOpened({ ...two, 7: two[6] }, 6, '/search', costs))).toEqual(['5', '6']);
	});

	it('forgets what stood at a page that was opened from nowhere', () => {
		expect(Object.keys(withOpened(two, 6, '/listings/b', null))).toEqual(['5']);
	});
});

describe('openerAt', () => {
	const entries = withOpened({}, 5, '/listings/a', feed);

	it('is the page behind the open one', () => {
		expect(openerAt(entries, 5, '/listings/a')).toEqual(feed);
		expect(openerAt({}, 5, '/listings/a')).toBeNull();
	});

	it('counts the jumps within the page', () => {
		expect(openerAt(entries, 7, '/listings/a')).toEqual({ ...feed, steps: 3 });
	});

	it('stays out of the history when the page behind is not in it', () => {
		const carried = withOpened({}, 5, '/listings/a', { ...feed, steps: 0 });
		expect(openerAt(carried, 7, '/listings/a')?.steps).toBe(0);
	});

	it('knows nothing of another page further on', () => {
		expect(openerAt(entries, 6, '/search')).toBeNull();
	});
});

describe('isStepUp', () => {
	it('is the way from a page under another one to that one', () => {
		expect(isStepUp('/listings/a/move', '/listings/a')).toBe(true);
		expect(isStepUp('/search/areas/b?new', '/search/areas')).toBe(true);
	});

	it('is not the way in, inTab or to the feed', () => {
		expect(isStepUp('/listings/a', '/listings/a/move')).toBe(false);
		expect(isStepUp('/notifications', '/listings/a')).toBe(false);
		expect(isStepUp('/listings/ab', '/listings/a')).toBe(false);
		expect(isStepUp('/notifications', '/')).toBe(false);
	});
});

describe('historyIndex', () => {
	it('reads the count SvelteKit keeps in the entry', () => {
		expect(historyIndex({ 'sveltekit:metadata': { historyIndex: 7 } })).toBe(7);
	});

	it('is unknown for any other entry', () => {
		expect(historyIndex(null)).toBeNull();
		expect(historyIndex({ other: 1 })).toBeNull();
		expect(historyIndex({ 'sveltekit:metadata': {} })).toBeNull();
	});
});

describe('openerAt', () => {
	it('keeps the tab the page behind was in', () => {
		const inTab = { ...home, tab: 'ongoing' as const };
		const entries = withOpened({}, 6, '/finances/summary', inTab);
		expect(openerAt(entries, 6, '/finances/summary')).toEqual(inTab);
		expect(openerAt(withOpened({}, 6, '/listings/a', feed), 6, '/listings/a')).toEqual(feed);
	});
});

describe('trailAt', () => {
	it('holds every page behind the open one', () => {
		const entries = withOpened(
			withOpened({}, 5, '/listings/a', feed),
			6,
			'/finances/summary',
			home
		);
		expect(trailAt(entries, 6, '/finances/summary')).toEqual({
			...home,
			behind: { ...feed, behind: null }
		});
	});

	it('goes on with what was kept when its tab was left', () => {
		const kept = { ...home, steps: 0, behind: { ...feed, steps: 0 } };
		expect(trailAt(withOpened({}, 5, '/finances/summary', kept), 5, '/finances/summary')).toEqual(
			kept
		);
	});
});
