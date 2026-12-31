import { isStepUp } from '#lib/nav/opened-from.ts';

/**
 * Page transitions between the app's pages (DESIGN.md, Motion). The header,
 * the phone's tabs and a section menu stay put; only the page under them moves:
 *
 * - `forward`: a page opened from another one (a listing from the feed, the
 *   notifications from anywhere) slides in from the right.
 * - `back`: the way back slides it out again.
 * - `switch`: changing tab or section. They lie beside each other, not on top:
 *   on a phone the pages pass sideways in the order of the tabs (`tabWay()`),
 *   on a wide screen they crossfade.
 * - `none`: the same page with other filters, no previous page, or another
 *   section of admin: nine short pages gone through in a row, where the empty
 *   moment in the middle of a crossfade reads as a flash.
 */
export type PageMove = 'forward' | 'back' | 'switch' | 'none';

export type MovePage = {
	routeId: string | null;
	path: string;
	/** The page it belongs under (top-bar.ts), or null for a tab's own pages. */
	parent: string | null;
	/** The page its arrow leads to, when it was opened from one. */
	opener?: string | null;
};

/**
 * What set the move off: a tab, the top bar's arrow, a step in the browser's
 * history (`steps` below 0 is back) or anything else, such as a link.
 * `across`: the page on top is one of another tab's own, opened by a link
 * (the costs from a home), and has an arrow for that reason.
 */
export type MoveBy =
	| { type: 'tab' }
	| { type: 'arrow' }
	| { type: 'history'; steps: number; across: boolean }
	| { type: 'link'; across: boolean };

/** Which way a phone's pages pass: towards a tab further on in the row, or one before; null when there is no telling. */
export function tabWay(from: number, to: number): 'next' | 'before' | null {
	if (from < 0 || to < 0 || from === to) return null;
	return to > from ? 'next' : 'before';
}

const inAdmin = (page: MovePage) => `${page.routeId}/`.startsWith('/(app)/admin/');

export function pageMove(from: MovePage | null, to: MovePage | null, by: MoveBy): PageMove {
	if (!from?.routeId || !to?.routeId) return 'none';
	const move = moveBetween(from, to, by);
	return move === 'switch' && inAdmin(from) && inAdmin(to) ? 'none' : move;
}

function moveBetween(from: MovePage, to: MovePage, by: MoveBy): PageMove {
	// Filters and views on the same page change only the query.
	if (from.path === to.path) return 'none';
	if (by.type === 'arrow') return 'back';
	// The open tab leads to its own start, which may lie under the open page.
	if (by.type === 'tab') return from.parent === to.path ? 'back' : 'switch';
	if (by.type === 'history' && by.steps < 0) {
		if (by.across) return 'back';
		// A step back undoes the move that opened the page, and so looks like its reverse.
		const opened = moveBetween(to, from, { type: 'link', across: false });
		return opened === 'forward' ? 'back' : opened === 'back' ? 'forward' : 'switch';
	}
	if (from.opener === to.path) return 'back';
	if (by.across) return 'forward';
	if (to.parent !== null) return isStepUp(from.path, to.path) ? 'back' : 'forward';
	return from.parent === to.path ? 'back' : 'switch';
}
