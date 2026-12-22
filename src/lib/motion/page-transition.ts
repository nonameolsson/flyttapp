import { isStepUp } from '#lib/nav/opened-from.ts';

/**
 * Page transitions between the app's pages (DESIGN.md, Motion). The header,
 * the phone's tabs and a section menu stay put; only the page under them moves:
 *
 * - `forward`: a page opened from another one (a listing from the feed, the
 *   notifications from anywhere) slides in from the right.
 * - `back`: the way back slides it out again.
 * - `switch`: changing tab or section crossfades, without movement: they lie
 *   beside each other, not on top.
 * - `none`: the same page with other filters, or no previous page.
 */
export type PageMove = 'forward' | 'back' | 'switch' | 'none';

export type MovePage = {
	routeId: string | null;
	path: string;
	/** The tab it lies in, or null for a page of no tab (the notifications). */
	tab: string | null;
	/** It lies on top of the page it was opened from: its top bar has an arrow. */
	stacked: boolean;
};

/**
 * What set the move off: a tab, the top bar's arrow, a step in the browser's
 * history (`steps` below 0 is back) or anything else, such as a link.
 */
export type MoveBy =
	{ type: 'tab' } | { type: 'arrow' } | { type: 'history'; steps: number } | { type: 'link' };

export function pageMove(from: MovePage | null, to: MovePage | null, by: MoveBy): PageMove {
	if (!from?.routeId || !to?.routeId) return 'none';
	// Filters and views on the same page change only the query.
	if (from.path === to.path) return 'none';
	if (by.type === 'arrow') return 'back';
	// The open tab leads to its own start, which lies under the open page.
	if (by.type === 'tab') return from.stacked && from.tab === to.tab ? 'back' : 'switch';
	// A step back undoes the move that opened the page, and so looks like its reverse.
	if (by.type === 'history' && by.steps < 0) {
		const opened = pageMove(to, from, { type: 'link' });
		return opened === 'forward' ? 'back' : opened === 'back' ? 'forward' : 'switch';
	}
	if (to.stacked) return isStepUp(from.path, to.path) ? 'back' : 'forward';
	return from.stacked && (from.tab === null || from.tab === to.tab) ? 'back' : 'switch';
}
