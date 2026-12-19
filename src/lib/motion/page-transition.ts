/**
 * Page transitions between the app's pages (DESIGN.md, Motion). The header
 * and a section menu stay put; only the page under them moves:
 *
 * - `forward`: opening one thing from a list (a listing from the feed, an
 *   area from the areas list) slides the new page in from the right.
 * - `back`: the way back slides the list in from the left.
 * - `switch`: changing tab or section crossfades, without movement.
 * - `none`: the same page with other filters, or no previous page.
 */
export type PageMove = 'forward' | 'back' | 'switch' | 'none';

/** How many `[param]` segments a route id has: one per thing opened. */
function depth(routeId: string): number {
	return routeId.split('/').filter((segment) => segment.startsWith('[')).length;
}

export function pageMove(
	from: { routeId: string | null; path: string } | null,
	to: { routeId: string | null; path: string } | null
): PageMove {
	if (!from?.routeId || !to?.routeId) return 'none';
	// Filters and views on the same page change only the query.
	if (from.path === to.path) return 'none';
	const delta = depth(to.routeId) - depth(from.routeId);
	if (delta > 0) return 'forward';
	if (delta < 0) return 'back';
	return 'switch';
}
