import { resolve } from '$app/paths';
import { COMPARE_PARAM } from '#lib/listings/compare.ts';
import { filtersFromUrl } from '#lib/listings/feed.ts';
import { listingName } from '#lib/listings/labels.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Where the phone's shell is used: narrow screens, and a phone on its side,
 * which is as wide as a small computer but low. The same as in app.css.
 */
export const PHONE_SHELL =
	'(max-width: 39.99rem), (max-width: 63.99rem) and (max-height: 28rem) and (pointer: coarse)';

/**
 * What a phone's top bar says on each page (DESIGN.md, Navigation): the
 * page's title, and on a page opened from another one an arrow back to it.
 * On a wide screen the bar shows the app's name and the tabs instead.
 */
export type TopBar = {
	title: string;
	/** What an arrow back to the page calls it, when that is not its title. */
	name?: string;
	/**
	 * The page this one belongs under: where its arrow leads when it was not
	 * opened from another page. Without it the bar shows the house key.
	 */
	back?: {
		href: string;
		label: string;
		/** It leads to the page's own start, whatever page it was opened from. */
		within?: true;
	};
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
	/** The homes picked for a new shared list. */
	homes?: { id: string }[];
	/** The address opens one moving box in the page. */
	box?: boolean;
};

const toListings = () => ({ href: resolve('/(app)'), label: m.listing_back() });
const toListing = (id: string | undefined, label: string) => ({
	href: id ? resolve('/(app)/listings/[id]', { id }) : resolve('/(app)'),
	label
});

/**
 * A tab's sections share its name as their title: the section menu under the
 * bar says which one is open.
 */
const search = (name: string): TopBar => ({ title: m.nav_search(), name });
const finances = (name: string): TopBar => ({ title: m.nav_finances(), name });
const settings = (name: string): TopBar => ({ title: m.nav_settings(), name });
const admin = (name: string): TopBar => ({ title: m.nav_admin(), name });

const BARS: Record<string, (data: TopBarData) => TopBar> = {
	'/(app)': () => ({ title: m.feed_title() }),
	'/(app)/notifications': () => ({ title: m.notifications_title(), back: toListings() }),
	'/(app)/compare': ({ columns = [] }) => ({
		title: m.compare_title(),
		back: { href: compareBackHref(columns), label: m.compare_back() }
	}),
	'/(app)/shortlists': ({ homes = [] }) => ({
		title: m.shortlist_title(),
		back: { href: compareBackHref(homes), label: m.shortlist_back() }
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
	'/(app)/listings/[id]/edit': ({ listing }) => ({
		title: m.listing_edit_title(),
		back: toListing(listing?.id, m.viewing_back())
	}),
	'/(app)/listings/[id]/furniture': ({ listing }) => ({
		title: m.fit_title(),
		back: toListing(listing?.id, m.viewing_back())
	}),
	'/(app)/listings/[id]/furniture/share': ({ listing }) => ({
		title: m.model_share(),
		back: {
			href: listing
				? resolve('/(app)/listings/[id]/furniture', { id: listing.id })
				: resolve('/(app)'),
			label: m.fit_title()
		}
	}),
	'/(app)/listings/[id]/move': ({ listing }) => ({
		title: m.move_title(),
		back: toListing(listing?.id, m.viewing_back())
	}),
	'/(app)/listings/[id]/move/inspection': ({ listing }) => ({
		title: m.inspection_title(),
		back: {
			href: listing ? resolve('/(app)/listings/[id]/move', { id: listing.id }) : resolve('/(app)'),
			label: m.move_title()
		}
	}),
	'/(app)/listings/[id]/move/boxes': ({ listing, box }) => ({
		title: m.boxes_title(),
		back:
			listing && box
				? {
						href: resolve('/(app)/listings/[id]/move/boxes', { id: listing.id }),
						label: m.boxes_all(),
						within: true
					}
				: {
						href: listing
							? resolve('/(app)/listings/[id]/move', { id: listing.id })
							: resolve('/(app)'),
						label: m.move_title()
					}
	}),
	'/(app)/listings/[id]/viewing': ({ listing }) => ({
		title: listing ? listingName(listing) : '',
		back: toListing(listing?.id, m.viewing_back()),
		ownHeading: true
	}),

	'/(app)/search': () => search(m.search_nav_wishes()),
	'/(app)/search/areas': () => search(m.areas_title()),
	'/(app)/search/areas/[id]': ({ area }) => ({
		title: area ? area.name : m.area_add_title(),
		back: { href: resolve('/(app)/search/areas'), label: m.area_back() },
		ownHeading: true
	}),
	'/(app)/search/places': () => search(m.places_title()),
	'/(app)/search/landlords': () => search(m.search_nav_landlords()),
	'/(app)/search/queues': () => search(m.queues_title()),

	'/(app)/finances': () => finances(m.finances_nav_about()),
	'/(app)/finances/summary': () => finances(m.finances_nav_application()),
	'/(app)/finances/autofill': () => ({
		title: m.autofill_title(),
		back: { href: resolve('/(app)/finances/summary'), label: m.finances_nav_application() }
	}),

	'/(app)/settings': () => settings(m.settings_alerts_title()),
	'/(app)/settings/household': () => settings(m.household_title()),
	'/(app)/settings/device': () => settings(m.device_title()),
	'/(app)/settings/account': () => settings(m.settings_nav_account()),
	'/(app)/settings/changelog': () => settings(m.changelog_title()),

	'/(app)/admin': () => admin(m.admin_nav_overview()),
	'/(app)/admin/log': () => ({
		title: m.admin_log_title(),
		back: { href: resolve('/(app)/admin'), label: m.admin_log_back() }
	}),
	'/(app)/admin/fetch': () => admin(m.admin_nav_fetch()),
	'/(app)/admin/listings': () => admin(m.admin_nav_listings()),
	'/(app)/admin/alerts': () => admin(m.admin_nav_alerts()),
	'/(app)/admin/households': () => admin(m.admin_nav_households()),
	'/(app)/admin/landlords': () => admin(m.admin_landlords_title()),
	'/(app)/admin/ai': () => admin(m.admin_nav_ai()),
	'/(app)/admin/admins': () => admin(m.admin_nav_admins()),
	'/(app)/admin/health': () => admin(m.admin_nav_health())
};

/** The bar for a page, or null where it only shows the app's name (an error page). */
export function topBar(routeId: string | null, data: TopBarData): TopBar | null {
	return (routeId && BARS[routeId]?.(data)) || null;
}

/** What an arrow back to a page calls it, or null for a page without a name of its own. */
export function pageName(
	routeId: string | null,
	data: TopBarData,
	params: Pick<URLSearchParams, 'get'>
): string | null {
	if (routeId === '/(app)') {
		const { view } = filtersFromUrl(params);
		if (view === 'saved') return m.feed_view_saved();
		if (view === 'not_interested') return m.feed_view_not_interested();
		return m.listing_back();
	}
	const bar = topBar(routeId, data);
	return bar?.name || bar?.title || null;
}

/** Back to the saved listings, with the compared or shared ones still picked. */
export function compareBackHref(columns: { id: string }[]): string {
	const saved = `${resolve('/(app)')}?view=saved`;
	if (columns.length === 0) return saved;
	return `${saved}&${COMPARE_PARAM}=${columns.map((c) => c.id).join(',')}`;
}

/**
 * The viewing checklist, the move-in inspection and the moving boxes have their
 * own bar at the bottom, and nothing else to do there.
 */
export function hidesTabs(routeId: string | null): boolean {
	return (
		routeId === '/(app)/listings/[id]/viewing' ||
		routeId === '/(app)/listings/[id]/move/inspection' ||
		routeId === '/(app)/listings/[id]/move/boxes'
	);
}
