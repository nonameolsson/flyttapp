// The pages a changelog entry can lead to, by the names their tabs and
// sections have in the app.
import { resolve } from '$app/paths';
import { m } from '#lib/paraglide/messages.js';
import type { ChangePage } from './entries.ts';

const under = (tab: string, section: string) => `${tab} > ${section}`;

const PAGES: Record<ChangePage, () => { href: string; name: string }> = {
	'/': () => ({ href: resolve('/(app)'), name: m.nav_home() }),
	'/listings/ask': () => ({ href: resolve('/(app)/listings/ask'), name: m.ask_title() }),
	'/listings/new': () => ({ href: resolve('/(app)/listings/new'), name: m.new_listing_title() }),
	'/notifications': () => ({
		href: resolve('/(app)/notifications'),
		name: m.notifications_title()
	}),
	'/search': () => ({
		href: resolve('/(app)/search'),
		name: under(m.nav_search(), m.search_nav_wishes())
	}),
	'/search/areas': () => ({
		href: resolve('/(app)/search/areas'),
		name: under(m.nav_search(), m.search_nav_areas())
	}),
	'/search/places': () => ({
		href: resolve('/(app)/search/places'),
		name: under(m.nav_search(), m.search_nav_places())
	}),
	'/search/queues': () => ({
		href: resolve('/(app)/search/queues'),
		name: under(m.nav_search(), m.search_nav_queues())
	}),
	'/finances': () => ({
		href: resolve('/(app)/finances'),
		name: under(m.nav_finances(), m.finances_nav_incomes())
	}),
	'/finances/costs': () => ({
		href: resolve('/(app)/finances/costs'),
		name: under(m.nav_finances(), m.finances_nav_costs())
	}),
	'/finances/summary': () => ({
		href: resolve('/(app)/finances/summary'),
		name: under(m.nav_finances(), m.finances_nav_summary())
	}),
	'/finances/templates': () => ({
		href: resolve('/(app)/finances/templates'),
		name: under(m.nav_finances(), m.finances_nav_templates())
	}),
	'/settings': () => ({
		href: resolve('/(app)/settings'),
		name: under(m.nav_settings(), m.settings_nav_alerts())
	}),
	'/settings/household': () => ({
		href: resolve('/(app)/settings/household'),
		name: under(m.nav_settings(), m.settings_nav_household())
	}),
	'/settings/device': () => ({
		href: resolve('/(app)/settings/device'),
		name: under(m.nav_settings(), m.settings_nav_device())
	}),
	'/settings/account': () => ({
		href: resolve('/(app)/settings/account'),
		name: under(m.nav_settings(), m.settings_nav_account())
	})
};

/** Where an entry's link goes, and what it is called. */
export const changePage = (page: ChangePage) => PAGES[page]();

/** What the dot and the count say to a screen reader. */
export const unseenLabel = (count: number): string =>
	count === 1 ? m.changelog_unseen_one() : m.changelog_unseen({ count });
