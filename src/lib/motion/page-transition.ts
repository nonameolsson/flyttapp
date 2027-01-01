import { isStepUp } from '#lib/nav/opened-from.ts';

/**
 * Page transitions between the app's pages (DESIGN.md, Motion). The header,
 * the phone's tabs and a section menu stay put; only the page under them moves:
 *
 * - `forward`: a page opened from another one (a listing from the feed, the
 *   notifications from anywhere) slides in from the right.
 * - `back`: the way back slides it out again.
 * - `up` and `down`: a task of its own (adding a home) comes up from below on a
 *   phone, and goes down again.
 * - `switch`: changing tab, or section within a section menu. They lie beside each other, not on top:
 *   on a phone the pages pass sideways in the order of the tabs (`tabWay()`),
 *   on a wide screen they crossfade.
 * - `none`: the same page with other filters, no previous page, or another
 *   section of admin: nine short pages gone through in a row, where the empty
 *   moment in the middle of a crossfade reads as a flash.
 */
export type PageMove = 'forward' | 'back' | 'up' | 'down' | 'switch' | 'none';

export type MovePage = {
	routeId: string | null;
	path: string;
	/** The page it belongs under (top-bar.ts), or null for a tab's own page. */
	parent: string | null;
	/** The page its arrow leads to, when it was opened from one. */
	opener?: string | null;
	/** The section menu it is an entry of, when the screen shows one (tabs.ts). */
	menu?: string | null;
	/** A task of its own, on a phone (top-bar.ts). */
	task?: boolean;
};

/**
 * What set the move off: a tab, the top bar's arrow, a step in the browser's
 * history (`steps` below 0 is back) or anything else, such as a link.
 */
export type MoveBy =
	{ type: 'tab' } | { type: 'arrow' } | { type: 'history'; steps: number } | { type: 'link' };

/** Which way a phone's pages pass: towards a tab further on in the row, or one before; null when there is no telling. */
export function tabWay(from: number, to: number): 'next' | 'before' | null {
	if (from < 0 || to < 0 || from === to) return null;
	return to > from ? 'next' : 'before';
}

const inAdmin = (page: MovePage) => `${page.routeId}/`.startsWith('/(app)/admin/');

export function pageMove(from: MovePage | null, to: MovePage | null, by: MoveBy): PageMove {
	if (!from?.routeId || !to?.routeId) return 'none';
	const move = moveBetween(from, to, by);
	if (to.task && move === 'forward') return 'up';
	if (from.task && move === 'back') return 'down';
	return move === 'switch' && inAdmin(from) && inAdmin(to) ? 'none' : move;
}

function moveBetween(from: MovePage, to: MovePage, by: MoveBy): PageMove {
	// Filters and views on the same page change only the query.
	if (from.path === to.path) return 'none';
	if (by.type === 'arrow') return 'back';
	// The open tab leads to its own start, which may lie under the open page.
	if (by.type === 'tab')
		return from.parent === to.path || from.opener === to.path ? 'back' : 'switch';
	if (by.type === 'history' && by.steps < 0) {
		// A step back undoes the move that opened the page, and so looks like its reverse.
		const opened = moveBetween(to, from, { type: 'link' });
		return opened === 'forward' ? 'back' : opened === 'back' ? 'forward' : 'switch';
	}
	if (from.opener === to.path) return 'back';
	// Beside each other in the same section menu.
	if (from.menu && from.menu === to.menu) return 'switch';
	if (to.parent !== null) return isStepUp(from.path, to.path) ? 'back' : 'forward';
	return from.parent === to.path ? 'back' : 'switch';
}
