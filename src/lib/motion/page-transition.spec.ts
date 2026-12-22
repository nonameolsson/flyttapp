import { describe, expect, it } from 'vitest';
import { pageMove, type MoveBy, type MovePage } from './page-transition.ts';

const page = (
	routeId: string,
	path: string,
	tab: string | null,
	stacked: boolean = false
): MovePage => ({ routeId, path, tab, stacked });

const feed = page('/(app)', '/', 'home');
const home = page('/(app)/listings/[id]', '/listings/a', 'home', true);
const plan = page('/(app)/listings/[id]/move', '/listings/a/move', 'home', true);
const ask = page('/(app)/listings/ask', '/listings/ask', 'home', true);
const bell = page('/(app)/notifications', '/notifications', null, true);
const wishes = page('/(app)/search', '/search', 'search');
const areas = page('/(app)/search/areas', '/search/areas', 'search');
const area = page('/(app)/search/areas/[id]', '/search/areas/b', 'search', true);

const link: MoveBy = { type: 'link' };
const tab: MoveBy = { type: 'tab' };
const arrow: MoveBy = { type: 'arrow' };
const history = (steps: number): MoveBy => ({ type: 'history', steps });

describe('pageMove', () => {
	it('slides forward when a page is opened from another one', () => {
		expect(pageMove(feed, home, link)).toBe('forward');
		expect(pageMove(feed, ask, link)).toBe('forward');
		expect(pageMove(home, plan, link)).toBe('forward');
		expect(pageMove(areas, area, link)).toBe('forward');
		expect(pageMove(wishes, bell, link)).toBe('forward');
		expect(pageMove(bell, home, link)).toBe('forward');
	});

	it('slides back by the arrow, wherever it leads', () => {
		expect(pageMove(home, feed, arrow)).toBe('back');
		expect(pageMove(home, bell, arrow)).toBe('back');
		expect(pageMove(bell, wishes, arrow)).toBe('back');
	});

	it('slides back by a link up, or when a form leads back to its list', () => {
		expect(pageMove(plan, home, link)).toBe('back');
		expect(pageMove(area, areas, link)).toBe('back');
		expect(pageMove(bell, feed, link)).toBe('back');
	});

	it('undoes the move that opened the page on a step back in the history', () => {
		expect(pageMove(home, feed, history(-1))).toBe('back');
		expect(pageMove(home, bell, history(-1))).toBe('back');
		expect(pageMove(home, plan, history(-1))).toBe('forward');
		expect(pageMove(areas, wishes, history(-1))).toBe('switch');
		expect(pageMove(wishes, home, history(-1))).toBe('switch');
		expect(pageMove(feed, home, history(1))).toBe('forward');
	});

	it('crossfades between tabs, also when a tab opens on a page deeper in', () => {
		expect(pageMove(feed, wishes, tab)).toBe('switch');
		expect(pageMove(home, wishes, tab)).toBe('switch');
		expect(pageMove(wishes, home, tab)).toBe('switch');
		expect(pageMove(home, wishes, link)).toBe('switch');
	});

	it('slides back when the open tab leads to its own start', () => {
		expect(pageMove(home, feed, tab)).toBe('back');
	});

	it('crossfades between sections', () => {
		expect(pageMove(wishes, areas, link)).toBe('switch');
	});

	it('stays still for filters on the same page and without a previous page', () => {
		expect(pageMove(feed, feed, link)).toBe('none');
		expect(pageMove(null, feed, link)).toBe('none');
		expect(pageMove(feed, { ...home, routeId: null }, link)).toBe('none');
	});
});
