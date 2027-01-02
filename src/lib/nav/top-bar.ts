import { resolve } from '$app/paths';
import { COMPARE_PARAM } from '#lib/listings/compare.ts';
import { filtersFromUrl } from '#lib/listings/feed.ts';
import type { Tab } from './tabs.ts';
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
		/** The page is a task of its own, which this leaves: "Cancel" in place of the arrow. */
		cancels?: true;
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
	/** The same homes as they stand in the address, on the page with their floor plans. */
	ids?: string;
	/** The homes picked for a new shared list. */
	homes?: { id: string }[];
	/** The address opens one moving box in the page. */
	box?: boolean;
	/** That box was opened from the unpacking. */
	unpacking?: boolean;
	/** The tab the page belongs to: a home leads back to the one it was opened from. */
	tab?: Tab | null;
	/** Homes are being picked on På gång, as its address says. */
	picking?: boolean;
	/** Which of the feed's views is open, as in its address. */
	view?: string | null;
	/** Hitta and På gång have no tabs: the member has stopped looking (spec 9). */
	searchOver?: boolean;
};

const toFind = () => ({ href: resolve('/(app)'), label: m.listing_back() });
const toOngoing = () => ({ href: resolve('/(app)/ongoing'), label: m.ongoing_back() });
const toMove = () => ({ href: resolve('/(app)/move'), label: m.move_tab_back() });
const toUs = () => ({ href: resolve('/(app)/us'), label: m.us_back() });
/** Where a home leads back to when no page of the app opened it. */
export const toHomes = (tab: Tab | null | undefined) =>
	tab === 'move' ? toMove() : tab === 'ongoing' || tab === 'us' ? toOngoing() : toFind();
const toListing = (id: string | undefined, label: string) => ({
	href: id ? resolve('/(app)/listings/[id]', { id }) : resolve('/(app)'),
	label
});

/** The moving plan: on Flytten, or for another home on a page of its own. */
const toPlan = (id: string | undefined, tab: Tab | null | undefined) =>
	tab === 'move' || !id
		? toMove()
		: { href: resolve('/(app)/listings/[id]/move', { id }), label: m.move_title() };

/**
 * Pages in a section menu share a title: the menu under the bar says which one
 * is open. The pages under Vi have no menu on a phone, and say their own name.
 */
const search = (name: string): TopBar => ({ title: m.search_title(), name, back: toFind() });
const admin = (name: string): TopBar => ({ title: m.nav_admin(), name, back: toUs() });
const us = (title: string): TopBar => ({ title, back: toUs() });

const BARS: Record<string, (data: TopBarData) => TopBar> = {
	'/(app)': ({ view }) =>
		view === 'saved'
			? { title: m.ongoing_map_title(), back: toOngoing() }
			: view === 'not-interested'
				? { title: m.feed_hidden_title(), back: { ...toFind(), within: true } }
				: { title: m.nav_find() },
	'/(app)/ongoing': ({ picking }) =>
		picking
			? {
					title: m.ongoing_pick_title(),
					back: {
						href: resolve('/(app)/ongoing'),
						label: m.ongoing_pick_stop(),
						within: true
					}
				}
			: { title: m.nav_ongoing() },
	'/(app)/move': () => ({ title: m.nav_move() }),
	'/(app)/us': () => ({ title: m.nav_us() }),
	'/(app)/us/furniture': () => us(m.furniture_title()),
	'/(app)/us/features': () => us(m.can_title()),
	'/(app)/notifications': () => ({ title: m.notifications_title(), back: toFind() }),
	'/(app)/compare': ({ columns = [] }) => ({
		title: m.compare_title(),
		back: { href: compareBackHref(columns), label: m.compare_back() }
	}),
	'/(app)/compare/plans': ({ ids = '' }) => ({
		title: m.compare_plans_title(),
		back: { href: `${resolve('/(app)/compare')}?ids=${ids}`, label: m.compare_title() }
	}),
	'/(app)/shortlists': ({ homes = [] }) => ({
		title: m.shortlist_title(),
		back: { href: compareBackHref(homes), label: m.shortlist_back() }
	}),
	'/(app)/landlords/[id]/vacancies': ({ landlord }) => ({
		title: m.vacancy_page_title({ landlord: landlord?.name ?? '' }),
		back: toFind(),
		ownHeading: true
	}),
	'/(app)/listings/new': () => ({
		title: m.new_listing_title(),
		back: { ...toFind(), label: m.nav_cancel(), cancels: true }
	}),
	'/(app)/listings/ask': () => ({ title: m.ask_title(), back: toFind() }),
	'/(app)/listings/[id]': ({ listing, tab }) => ({
		title: listing ? listingName(listing) : '',
		back: toHomes(tab),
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
	'/(app)/listings/[id]/share/choices': ({ listing }) => ({
		title: m.home_page_title(),
		back: toListing(listing?.id, m.shortlist_home_back())
	}),
	'/(app)/listings/[id]/move': ({ listing, tab }) => ({
		title: m.move_title(),
		back: tab === 'move' ? toMove() : toListing(listing?.id, m.viewing_back())
	}),
	'/(app)/listings/[id]/move/inspection': ({ listing, tab }) => ({
		title: m.inspection_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/day': ({ listing, tab }) => ({
		title: m.day_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/lists': ({ listing, tab }) => ({
		title: m.lists_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/costs': ({ listing, tab }) => ({
		title: m.costs_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/boxes': ({ listing, box, unpacking, tab }) => ({
		title: m.boxes_title(),
		back:
			listing && box
				? {
						href: `${resolve('/(app)/listings/[id]/move/boxes', { id: listing.id })}${unpacking ? '?unpack' : ''}`,
						label: unpacking ? m.boxes_unpack_back() : m.boxes_all(),
						within: true
					}
				: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/helpers': ({ listing, tab }) => ({
		title: m.helpers_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/memories': ({ listing, tab }) => ({
		title: m.memories_title(),
		back: toPlan(listing?.id, tab)
	}),
	'/(app)/listings/[id]/move/memories/share': ({ listing }) => ({
		title: m.recap_share(),
		back: listing
			? {
					href: resolve('/(app)/listings/[id]/move/memories', { id: listing.id }),
					label: m.memories_title()
				}
			: toMove()
	}),
	'/(app)/listings/[id]/move/helpers/shows': ({ listing }) => ({
		title: m.invite_settings_title(),
		// A transition asks before the home is there.
		back: listing
			? {
					href: resolve('/(app)/listings/[id]/move/helpers', { id: listing.id }),
					label: m.helpers_title()
				}
			: toMove()
	}),
	'/(app)/listings/[id]/viewing': ({ listing }) => ({
		title: listing ? listingName(listing) : '',
		back: toListing(listing?.id, m.viewing_back())
	}),

	'/(app)/search': () => search(m.search_nav_wishes()),
	'/(app)/search/areas': () => search(m.areas_title()),
	'/(app)/search/areas/[id]': ({ area }) => ({
		title: area ? area.name : m.area_add_title(),
		back: { href: resolve('/(app)/search/areas'), label: m.area_back() },
		ownHeading: true
	}),
	'/(app)/search/places': () => us(m.places_title()),
	'/(app)/search/landlords': () => search(m.search_nav_landlords()),
	'/(app)/search/queues': () => us(m.queues_title()),

	'/(app)/finances': () => us(m.finances_nav_about()),
	'/(app)/finances/summary': () => us(m.finances_nav_application()),
	'/(app)/finances/autofill': () => ({
		title: m.autofill_title(),
		back: { href: resolve('/(app)/finances/summary'), label: m.finances_nav_application() }
	}),

	'/(app)/settings': () => us(m.settings_alerts_title()),
	'/(app)/settings/household': () => us(m.household_title()),
	'/(app)/settings/device': () => us(m.device_title()),
	'/(app)/settings/account': () => us(m.settings_nav_account()),
	'/(app)/settings/changelog': () => us(m.changelog_title()),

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
	'/(app)/admin/ai/voice': () => ({
		title: m.voice_test_title(),
		back: { href: resolve('/(app)/admin/ai'), label: m.admin_nav_ai() }
	}),
	'/(app)/admin/admins': () => admin(m.admin_nav_admins()),
	'/(app)/admin/health': () => admin(m.admin_nav_health())
};

/** The bar for a page, or null where it only shows the app's name (an error page). */
export function topBar(routeId: string | null, data: TopBarData): TopBar | null {
	const bar = (routeId && BARS[routeId]?.(data)) || null;
	if (!bar || !data.searchOver) return bar;
	// Under Vi while they have no tabs of their own.
	if ((routeId === '/(app)' || routeId === '/(app)/ongoing') && !bar.back)
		return { ...bar, back: toUs() };
	// Hitta is not there to go back to, except from a view within it or its settings.
	return bar.back?.href === resolve('/(app)') &&
		!bar.back.within &&
		!routeId?.startsWith('/(app)/search')
		? { ...bar, back: bar.back.cancels ? { ...bar.back, href: toMove().href } : toMove() }
		: bar;
}

/** What an arrow back to a page calls it, or null for a page without a name of its own. */
export function pageName(
	routeId: string | null,
	data: TopBarData,
	params: Pick<URLSearchParams, 'get'>
): string | null {
	if (routeId === '/(app)') {
		const { view } = filtersFromUrl(params);
		if (view === 'saved') return m.ongoing_map_title();
		if (view === 'not_interested') return m.feed_hidden_title();
		return m.nav_find();
	}
	const bar = topBar(routeId, data);
	return bar?.name || bar?.title || null;
}

/** Back to På gång, with the compared or shared homes still picked. */
export function compareBackHref(columns: { id: string }[]): string {
	const ongoing = resolve('/(app)/ongoing');
	if (columns.length === 0) return ongoing;
	return `${ongoing}?${COMPARE_PARAM}=${columns.map((c) => c.id).join(',')}`;
}

/** A task of its own, which comes up from below on a phone and is left with Cancel. */
export const isTask = (routeId: string | null): boolean => routeId === '/(app)/listings/new';

/**
 * The viewing checklist, the move-in inspection and the moving boxes have their
 * own bar at the bottom, and nothing else to do there. Nor has a task.
 */
export function hidesTabs(routeId: string | null): boolean {
	return (
		isTask(routeId) ||
		routeId === '/(app)/listings/[id]/viewing' ||
		routeId === '/(app)/listings/[id]/move/inspection' ||
		routeId === '/(app)/listings/[id]/move/boxes'
	);
}
