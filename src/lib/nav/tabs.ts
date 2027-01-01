/**
 * The tabs (spec 9, DESIGN.md Navigation) and which of them a page
 * belongs to. A page keeps its address wherever it belongs: only this says
 * which tab is lit, where the phone's arrow leads without a page behind it,
 * and which section menu a wide screen shows.
 *
 * - `move` (Flytten): the move to a signed home, first and only while there is one.
 * - `find` (Hitta): homes to go through, and what the household is looking for.
 * - `ongoing` (På gång): the homes the household has acted on.
 * - `us` (Vi): the household, its papers and its things, and the app.
 */
export type Tab = 'move' | 'find' | 'ongoing' | 'us';

/** The page each tab starts on. */
export const TAB_ROUTE = {
	move: '/(app)/move',
	find: '/(app)',
	ongoing: '/(app)/ongoing',
	us: '/(app)/us'
} as const satisfies Record<Tab, string>;

export const TABS: readonly Tab[] = ['move', 'find', 'ongoing', 'us'];

/** The tabs for finding a home: gone from the signed contract for a member who has stopped looking. */
const SEARCHING: readonly Tab[] = ['find', 'ongoing'];

/**
 * The tabs a member sees: Flytten only while there is a move (spec 7.19), and
 * only it and Vi once the member's search is over.
 */
export const tabsShown = (moving: boolean, searchOver = false): readonly Tab[] =>
	TABS.filter((tab) =>
		tab === 'move' ? moving : !(moving && searchOver) || !SEARCHING.includes(tab)
	);

/** Pages under another tab than their address says. */
const OWN: Record<string, Tab> = {
	'/(app)/listings/new': 'find',
	'/(app)/listings/ask': 'find',
	'/(app)/compare': 'ongoing',
	'/(app)/compare/plans': 'ongoing',
	'/(app)/shortlists': 'ongoing',
	'/(app)/search/places': 'us',
	'/(app)/search/queues': 'us'
};

const UNDER: [prefix: string, tab: Tab][] = [
	['/(app)/move', 'move'],
	['/(app)/ongoing', 'ongoing'],
	['/(app)/search', 'find'],
	['/(app)/us', 'us'],
	['/(app)/finances', 'us'],
	['/(app)/settings', 'us'],
	['/(app)/admin', 'us']
];

/** A home and the pages under it: they belong to the tab they were opened from. */
export function isHomePage(routeId: string | null | undefined): boolean {
	return `${routeId}/`.startsWith('/(app)/listings/[id]/');
}

/** The moving plan, the inspection and the boxes of a home. */
const isMovingPage = (routeId: string) => `${routeId}/`.startsWith('/(app)/listings/[id]/move/');

/**
 * The tab a page belongs to, or null for one that belongs to none (the
 * notifications, a landlord's vacancies).
 */
export function tabOf(
	routeId: string | null | undefined,
	{ searchOver = false, ...at }: PageAt & { searchOver?: boolean } = {}
): Tab | null {
	const tab = tabByPage(routeId, at);
	// Their pages are found under Vi while their tabs are away.
	return searchOver && tab && SEARCHING.includes(tab) ? 'us' : tab;
}

type PageAt = {
	view?: string | null;
	homeTab?: Tab | null;
	/** The page is about the home that Flytten is about. */
	moving?: boolean;
};

function tabByPage(
	routeId: string | null | undefined,
	{ view, homeTab, moving = false }: PageAt
): Tab | null {
	if (!routeId) return null;
	// The household's own homes on the map.
	if (routeId === TAB_ROUTE.find) return view === 'saved' ? 'ongoing' : 'find';
	// Wherever they were opened from: they are what that tab is for.
	if (moving && isMovingPage(routeId)) return 'move';
	if (isHomePage(routeId)) return homeTab ?? 'find';
	return (
		OWN[routeId] ?? UNDER.find(([prefix]) => `${routeId}/`.startsWith(`${prefix}/`))?.[1] ?? null
	);
}

/** The tab of a home that was opened from no page of the app (a notice, a shared link). */
export function homeTabFor(status: string | null | undefined): Tab {
	return !status || status === 'new' ? 'find' : 'ongoing';
}

/** Pages that lie beside each other in one section menu. */
export type Menu = 'search' | 'us' | 'admin';

const MENUS: Record<Menu, readonly string[]> = {
	search: ['/(app)/search', '/(app)/search/areas', '/(app)/search/landlords'],
	us: [
		'/(app)/finances',
		'/(app)/finances/summary',
		'/(app)/settings/household',
		'/(app)/us/furniture',
		'/(app)/search/places',
		'/(app)/search/queues',
		'/(app)/settings',
		'/(app)/settings/device',
		'/(app)/settings/account',
		'/(app)/us/features',
		'/(app)/settings/changelog'
	],
	admin: [
		'/(app)/admin',
		'/(app)/admin/fetch',
		'/(app)/admin/alerts',
		'/(app)/admin/ai',
		'/(app)/admin/listings',
		'/(app)/admin/households',
		'/(app)/admin/landlords',
		'/(app)/admin/admins',
		'/(app)/admin/health'
	]
};

/**
 * The section menu a page is an entry of. A phone has no menu for the pages
 * under Vi: there the tab's own page lists them, and an arrow leads back.
 */
export function menuOf(routeId: string | null | undefined, phone: boolean): Menu | null {
	const menu = (Object.keys(MENUS) as Menu[]).find((name) => MENUS[name].includes(routeId ?? ''));
	return !menu || (menu === 'us' && phone) ? null : menu;
}
