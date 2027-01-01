import { layoutsAbove, pageKey, type KeptPages } from './kept-pages.ts';

/**
 * Fetching pages ahead of the tap: the tabs, the open tab's sections and the
 * homes on screen. One at a time and never while the app is in the
 * background or the member saves data, so it stays out of the way.
 */

const US_TAB = '/us';
const TABS = ['/', '/ongoing', US_TAB];
const MOVE = '/move';
/** What each tab leads on to: its section menu, or the list on its own page. */
const SEARCH = ['/search', '/search/areas', '/search/landlords'];
const US = [
	'/finances',
	'/finances/summary',
	'/us/furniture',
	'/search/places',
	'/search/queues',
	'/settings/household',
	'/settings',
	'/settings/device',
	'/settings/account'
];
const ADMIN = '/admin';
const ADMIN_SECTIONS = ['fetch', 'alerts', 'ai', 'listings', 'households', 'landlords', 'admins'];
/** Homes fetched ahead at most between two page openings; scrolling far should not ask for them all. */
const MAX_HOMES = 12;
/** How long a home stays on screen before it is worth fetching. */
const DWELL_MS = 400;

/** The pages one tap away from a page, nearest first; `moving` when there is a tab for the move, `searching` while there are tabs for finding a home. */
export function nextPages(pathname: string, moving = false, searching = true): string[] {
	const tabs = [...(moving ? [MOVE] : []), ...(searching ? TABS : [US_TAB])];
	// Only from inside admin: to everyone else its pages do not exist. Its
	// sections come first, since an admin goes through several in a row.
	if (`${pathname}/`.startsWith(`${ADMIN}/`)) {
		const pages = [ADMIN, ...ADMIN_SECTIONS.map((name) => `${ADMIN}/${name}`), ...tabs];
		return pages.filter((path) => path !== pathname);
	}
	const sections =
		pathname === '/'
			? SEARCH.slice(0, 1)
			: pathname === '/us' || US.includes(pathname)
				? US
				: SEARCH.includes(pathname)
					? SEARCH
					: [];
	return [...tabs, ...sections].filter((path) => path !== pathname);
}

type Connection = { saveData?: boolean; effectiveType?: string };

function mayFetchAhead(): boolean {
	const { connection } = navigator as Navigator & { connection?: Connection };
	return (
		document.visibilityState === 'visible' &&
		navigator.onLine &&
		!connection?.saveData &&
		!/2g/.test(connection?.effectiveType ?? '')
	);
}

export class Ahead {
	#pages: KeptPages;
	#queue: string[] = [];
	#running = false;
	#homes = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(pages: KeptPages) {
		this.#pages = pages;
	}

	/** Fetches the pages one tap away, once the page has settled. */
	soon(delay = 600) {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			this.#homes = 0;
			// Only the app's own pages: not the front door or the setup wizard.
			if (!document.querySelector('.app-header')) return;
			const has = (tab: string) => document.querySelector(`.tab-bar [data-tab="${tab}"]`) !== null;
			this.#add(nextPages(location.pathname, has('move'), has('find')));
		}, delay);
	}

	#add(paths: string[]) {
		this.#queue = [...paths, ...this.#queue.filter((path) => !paths.includes(path))];
		void this.#run();
	}

	async #run() {
		if (this.#running) return;
		this.#running = true;
		while (this.#queue.length > 0 && mayFetchAhead()) await this.#pages.warm(this.#queue.shift()!);
		this.#queue = [];
		this.#running = false;
	}

	/** An attachment for a list of links to homes: fetches those that stay on screen. */
	homes = (list: HTMLElement) => {
		const waiting = new Map<Element, ReturnType<typeof setTimeout>>();
		const seen = new IntersectionObserver((entries) => {
			for (const { target, isIntersecting } of entries) {
				clearTimeout(waiting.get(target));
				waiting.delete(target);
				if (!isIntersecting) continue;
				waiting.set(
					target,
					setTimeout(() => {
						const path = pageKey(new URL((target as HTMLAnchorElement).href));
						if (this.#homes >= MAX_HOMES || this.#pages.has(path)) return;
						this.#homes++;
						this.#add([path]);
					}, DWELL_MS)
				);
			}
		});
		const observe = (root: ParentNode) => {
			for (const link of root.querySelectorAll<HTMLAnchorElement>('a.coupon-title'))
				if (layoutsAbove(new URL(link.href).pathname) !== null) seen.observe(link);
		};
		observe(list);
		const changed = new MutationObserver((records) => {
			for (const { addedNodes, removedNodes } of records) {
				for (const node of addedNodes) if (node instanceof Element) observe(node);
				for (const node of removedNodes) {
					if (!(node instanceof Element)) continue;
					for (const link of node.querySelectorAll('a.coupon-title')) {
						seen.unobserve(link);
						clearTimeout(waiting.get(link));
						waiting.delete(link);
					}
				}
			}
		});
		changed.observe(list, { childList: true });
		return () => {
			changed.disconnect();
			seen.disconnect();
			for (const timer of waiting.values()) clearTimeout(timer);
		};
	};
}
