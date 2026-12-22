import { resolve } from '$app/paths';
import { COMPARE_PARAM } from '#lib/listings/compare.ts';
import { listingName } from '#lib/listings/labels.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * What a phone's top bar says on each page (DESIGN.md, Navigation): the
 * page's title, and on a page opened from another one an arrow back to it.
 * On a wide screen the bar shows the app's name and the tabs instead.
 */
export type TopBar = {
	title: string;
	/** The page this one belongs under. Without it the bar shows the house key. */
	back?: { href: string; label: string };
	/**
	 * The heading stays on the page, because it is a name (of any length) and
	 * may travel in from its key tag. The bar then says where the arrow leads,
	 * and takes over the title once the heading has scrolled away. Otherwise
	 * the bar shows the title in the heading's place.
	 */
	ownHeading?: boolean;
};

type Named = Parameters<typeof listingName>[0];

/** The loaded data the titles need, as `page.data` holds it. */
export type TopBarData = {
	listing?: Named & { id: string };
	area?: { name: string } | null;
	landlord?: { name: string };
	columns?: { id: string }[];
};

const toListings = () => ({ href: resolve('/(app)'), label: m.listing_back() });
const toListing = (id: string | undefined, label: string) => ({
	href: id ? resolve('/(app)/listings/[id]', { id }) : resolve('/(app)'),
	label
});

const BARS: Record<string, (data: TopBarData) => TopBar> = {
	'/(app)': () => ({ title: m.feed_title() }),
	'/(app)/notifications': () => ({ title: m.notifications_title(), back: toListings() }),
	'/(app)/compare': ({ columns = [] }) => ({
		title: m.compare_title(),
		back: { href: compareBackHref(columns), label: m.compare_back() }
	}),
	'/(app)/landlords/[id]/vacancies': ({ landlord }) => ({
		title: m.vacancy_page_title({ landlord: landlord?.name ?? '' }),
		back: toListings(),
		ownHeading: true
	}),
	'/(app)/listings/new': () => ({ title: m.new_listing_title(), back: toListings() }),
	'/(app)/listings/ask': () => ({ title: m.ask_title(), back: toListings() }),
	'/(app)/listings/[id]': ({ listing }) => ({
		title: listing ? listingName(listing) : '',
		back: toListings(),
		ownHeading: true
	}),
	'/(app)/listings/[id]/move': ({ listing }) => ({
		title: m.move_title(),
		back: toListing(listing?.id, m.viewing_back())
	}),
	'/(app)/listings/[id]/viewing': ({ listing }) => ({
		title: listing ? listingName(listing) : '',
		back: toListing(listing?.id, m.viewing_back()),
		ownHeading: true
	}),

	'/(app)/search': () => ({ title: m.search_nav_wishes() }),
	'/(app)/search/areas': () => ({ title: m.areas_title() }),
	'/(app)/search/areas/[id]': ({ area }) => ({
		title: area ? area.name : m.area_add_title(),
		back: { href: resolve('/(app)/search/areas'), label: m.area_back() },
		ownHeading: true
	}),
	'/(app)/search/places': () => ({ title: m.places_title() }),
	'/(app)/search/landlords': () => ({ title: m.search_nav_landlords() }),
	'/(app)/search/queues': () => ({ title: m.queues_title() }),

	'/(app)/finances': () => ({ title: m.finances_title() }),
	'/(app)/finances/costs': () => ({ title: m.finances_nav_costs() }),
	'/(app)/finances/summary': () => ({ title: m.summary_title() }),
	'/(app)/finances/templates': () => ({ title: m.templates_title() }),

	'/(app)/settings': () => ({ title: m.settings_nav_alerts() }),
	'/(app)/settings/household': () => ({ title: m.household_title() }),
	'/(app)/settings/device': () => ({ title: m.device_title() }),
	'/(app)/settings/account': () => ({ title: m.settings_nav_account() }),
	'/(app)/settings/changelog': () => ({ title: m.changelog_title() }),

	'/(app)/admin': () => ({ title: m.admin_nav_overview() }),
	'/(app)/admin/log': () => ({
		title: m.admin_log_title(),
		back: { href: resolve('/(app)/admin'), label: m.admin_log_back() }
	}),
	'/(app)/admin/fetch': () => ({ title: m.admin_nav_fetch() }),
	'/(app)/admin/listings': () => ({ title: m.admin_nav_listings() }),
	'/(app)/admin/alerts': () => ({ title: m.admin_nav_alerts() }),
	'/(app)/admin/households': () => ({ title: m.admin_nav_households() }),
	'/(app)/admin/landlords': () => ({ title: m.admin_landlords_title() }),
	'/(app)/admin/ai': () => ({ title: m.admin_nav_ai() }),
	'/(app)/admin/admins': () => ({ title: m.admin_nav_admins() }),
	'/(app)/admin/health': () => ({ title: m.admin_nav_health() })
};

/** The bar for a page, or null where it only shows the app's name (an error page). */
export function topBar(routeId: string | null, data: TopBarData): TopBar | null {
	return (routeId && BARS[routeId]?.(data)) || null;
}

/** Back to the saved listings, with the compared ones still picked. */
export function compareBackHref(columns: { id: string }[]): string {
	return `${resolve('/(app)')}?view=saved&${COMPARE_PARAM}=${columns.map((c) => c.id).join(',')}`;
}

/** The viewing checklist has its own bar at the bottom, and nothing else to do there. */
export function hidesTabs(routeId: string | null): boolean {
	return routeId === '/(app)/listings/[id]/viewing';
}
