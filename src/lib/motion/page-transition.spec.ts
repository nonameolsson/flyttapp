import { describe, expect, it } from 'vitest';
import { pageMove, tabWay, type MoveBy, type MovePage } from './page-transition.ts';

const page = (
	routeId: string,
	path: string,
	parent: string | null = null,
	menu: string | null = null
): MovePage => ({ routeId, path, parent, menu });

const feed = page('/(app)', '/');
const ongoing = page('/(app)/ongoing', '/ongoing');
const us = page('/(app)/us', '/us');
const home = page('/(app)/listings/[id]', '/listings/a', '/');
const plan = page('/(app)/listings/[id]/move', '/listings/a/move', '/listings/a');
const ask = page('/(app)/listings/ask', '/listings/ask', '/');
const bell = page('/(app)/notifications', '/notifications', '/');
const wishes = page('/(app)/search', '/search', '/', 'search');
const areas = page('/(app)/search/areas', '/search/areas', '/', 'search');
const area = page('/(app)/search/areas/[id]', '/search/areas/b', '/search/areas');
const costs = page('/(app)/finances/summary', '/finances/summary', '/us', 'us');
const alerts = page('/(app)/settings', '/settings', '/us', 'us');

const admin = page('/(app)/admin', '/admin', '/us', 'admin');
const fetching = page('/(app)/admin/fetch', '/admin/fetch', '/us', 'admin');
const log = page('/(app)/admin/log', '/admin/log', '/admin');

const link: MoveBy = { type: 'link' };
const tab: MoveBy = { type: 'tab' };
const arrow: MoveBy = { type: 'arrow' };
const history = (steps: number): MoveBy => ({ type: 'history', steps });

/** A page under Vi on a phone, which has no section menu there. */
const onPhone = (at: MovePage): MovePage => ({ ...at, menu: null });

describe('pageMove', () => {
	it('brings a task up from below, and down again whichever way it is left', () => {
		const task = { ...page('/(app)/listings/new', '/listings/new', '/'), task: true };
		expect(pageMove(feed, task, link)).toBe('up');
		expect(pageMove(task, feed, arrow)).toBe('down');
		expect(pageMove(task, feed, history(-1))).toBe('down');
		// Done: on to the home that was added.
		expect(pageMove(task, home, link)).toBe('forward');
	});

	it('slides forward when a page is opened from another one', () => {
		expect(pageMove(feed, home, link)).toBe('forward');
		expect(pageMove(ongoing, home, link)).toBe('forward');
		expect(pageMove(feed, ask, link)).toBe('forward');
		expect(pageMove(feed, wishes, link)).toBe('forward');
		expect(pageMove(us, onPhone(alerts), link)).toBe('forward');
		expect(pageMove(home, plan, link)).toBe('forward');
		expect(pageMove(areas, area, link)).toBe('forward');
		expect(pageMove(wishes, bell, link)).toBe('forward');
		expect(pageMove(bell, home, link)).toBe('forward');
	});

	it('slides forward to a page of another tab opened by a link, and back out of it', () => {
		expect(pageMove(home, costs, link)).toBe('forward');
		expect(pageMove(bell, alerts, link)).toBe('forward');
		expect(pageMove(costs, home, arrow)).toBe('back');
		expect(pageMove(costs, home, history(-1))).toBe('back');
		expect(pageMove(alerts, bell, history(-1))).toBe('back');
		expect(pageMove(home, costs, history(1))).toBe('forward');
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
		expect(pageMove(fetching, us, tab)).toBe('back');
	});

	it('undoes the move that opened the page on a step back in the history', () => {
		expect(pageMove(home, feed, history(-1))).toBe('back');
		expect(pageMove(home, bell, history(-1))).toBe('back');
		expect(pageMove(home, plan, history(-1))).toBe('forward');
		expect(pageMove(areas, wishes, history(-1))).toBe('switch');
		expect(pageMove(feed, home, history(1))).toBe('forward');
	});

	it('crossfades between tabs, also when a tab opens on a page deeper in', () => {
		expect(pageMove(feed, us, tab)).toBe('switch');
		expect(pageMove(home, us, tab)).toBe('switch');
		expect(pageMove(us, home, tab)).toBe('switch');
	});

	it('slides back when the open tab leads to the page under this one', () => {
		expect(pageMove(home, feed, tab)).toBe('back');
		expect(pageMove({ ...home, opener: '/ongoing' }, ongoing, tab)).toBe('back');
		expect(pageMove(area, feed, tab)).toBe('switch');
	});

	it('crossfades between the entries of a section menu', () => {
		expect(pageMove(wishes, areas, link)).toBe('switch');
		expect(pageMove(costs, alerts, link)).toBe('switch');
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
