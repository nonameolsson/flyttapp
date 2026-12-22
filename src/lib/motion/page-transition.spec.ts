import { describe, expect, it } from 'vitest';
import { pageMove, tabWay, type MoveBy, type MovePage } from './page-transition.ts';

const page = (routeId: string, path: string, parent: string | null = null): MovePage => ({
	routeId,
	path,
	parent
});

const feed = page('/(app)', '/');
const home = page('/(app)/listings/[id]', '/listings/a', '/');
const plan = page('/(app)/listings/[id]/move', '/listings/a/move', '/listings/a');
const ask = page('/(app)/listings/ask', '/listings/ask', '/');
const bell = page('/(app)/notifications', '/notifications', '/');
const wishes = page('/(app)/search', '/search');
const places = page('/(app)/search/places', '/search/places');
const areas = page('/(app)/search/areas', '/search/areas');
const area = page('/(app)/search/areas/[id]', '/search/areas/b', '/search/areas');
const costs = page('/(app)/finances/summary', '/finances/summary');
const alerts = page('/(app)/settings', '/settings');

const admin = page('/(app)/admin', '/admin');
const fetching = page('/(app)/admin/fetch', '/admin/fetch');
const log = page('/(app)/admin/log', '/admin/log', '/admin');

const link: MoveBy = { type: 'link', across: false };
const across: MoveBy = { type: 'link', across: true };
const tab: MoveBy = { type: 'tab' };
const arrow: MoveBy = { type: 'arrow' };
const history = (steps: number, across = false): MoveBy => ({ type: 'history', steps, across });

describe('pageMove', () => {
	it('slides forward when a page is opened from another one', () => {
		expect(pageMove(feed, home, link)).toBe('forward');
		expect(pageMove(feed, ask, link)).toBe('forward');
		expect(pageMove(home, plan, link)).toBe('forward');
		expect(pageMove(areas, area, link)).toBe('forward');
		expect(pageMove(wishes, bell, link)).toBe('forward');
		expect(pageMove(bell, home, link)).toBe('forward');
	});

	it('slides forward to a page of another tab opened by a link, and back out of it', () => {
		expect(pageMove(home, costs, across)).toBe('forward');
		expect(pageMove(bell, alerts, across)).toBe('forward');
		expect(pageMove(costs, home, arrow)).toBe('back');
		expect(pageMove(costs, home, history(-1, true))).toBe('back');
		expect(pageMove(alerts, bell, history(-1, true))).toBe('back');
		expect(pageMove(home, costs, history(1, true))).toBe('forward');
		expect(pageMove({ ...costs, opener: '/listings/a' }, home, link)).toBe('back');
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

	it("changes admin's sections at once, but still moves in and out of its pages", () => {
		expect(pageMove(admin, fetching, link)).toBe('none');
		expect(pageMove(fetching, admin, link)).toBe('none');
		expect(pageMove(fetching, admin, history(-1))).toBe('none');
		expect(pageMove(admin, log, link)).toBe('forward');
		expect(pageMove(log, admin, history(-1))).toBe('back');
		expect(pageMove(feed, admin, tab)).toBe('switch');
		expect(pageMove(fetching, alerts, link)).toBe('switch');
	});

	it('undoes the move that opened the page on a step back in the history', () => {
		expect(pageMove(home, feed, history(-1))).toBe('back');
		expect(pageMove(home, bell, history(-1))).toBe('back');
		expect(pageMove(home, plan, history(-1))).toBe('forward');
		expect(pageMove(areas, wishes, history(-1))).toBe('switch');
		expect(pageMove(feed, home, history(1))).toBe('forward');
	});

	it('crossfades between tabs, also when a tab opens on a page deeper in', () => {
		expect(pageMove(feed, wishes, tab)).toBe('switch');
		expect(pageMove(home, wishes, tab)).toBe('switch');
		expect(pageMove(wishes, home, tab)).toBe('switch');
	});

	it('slides back when the open tab leads to the page under this one', () => {
		expect(pageMove(home, feed, tab)).toBe('back');
		expect(pageMove(area, wishes, tab)).toBe('switch');
	});

	it('crossfades between sections, also from a page opened in one of them', () => {
		expect(pageMove(wishes, areas, link)).toBe('switch');
		expect(pageMove(area, places, link)).toBe('switch');
	});

	it('stays still for filters on the same page and without a previous page', () => {
		expect(pageMove(feed, feed, link)).toBe('none');
		expect(pageMove(null, feed, link)).toBe('none');
		expect(pageMove(feed, { ...home, routeId: null }, link)).toBe('none');
	});
});

describe('tabWay', () => {
	it('follows the order of the tabs', () => {
		expect(tabWay(0, 3)).toBe('next');
		expect(tabWay(2, 1)).toBe('before');
	});

	it('has no way from a page outside the tabs, or within one', () => {
		expect(tabWay(-1, 2)).toBeNull();
		expect(tabWay(2, 2)).toBeNull();
	});
});
