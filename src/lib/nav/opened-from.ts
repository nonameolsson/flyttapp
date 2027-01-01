import type { Tab } from './tabs.ts';

/**
 * Which page each page was opened from, so that the arrow in a phone's top
 * bar leads back there, to the same place on it (top-bar.ts). Kept per entry
 * in the tab's history: it holds however many steps the member goes back, and
 * after a reload. In this browser tab only, and cleared at sign-out.
 */

const KEY = 'flyttapp:opened-from';

export type Opener = {
	/** Path and query. */
	path: string;
	/** What the page calls itself, for the arrow. */
	name: string;
	/** How far down it was. */
	y: number;
	/**
	 * How many entries behind the open page it is. 0 when it is not behind it:
	 * the member came back to the open page by its tab (tab-places.ts).
	 */
	steps: number;
	/** The tab the page was in: a home opened from it stays there (tabs.ts). */
	tab?: Tab | null;
	/** What that page was opened from in its turn, kept when its tab is left (tab-places.ts). */
	behind?: Opener | null;
	/** It was laid behind the open page (tab-stack.ts): the browser does not know how far down it was. */
	laid?: true;
};

/** `on`: the path of the page that was opened. */
type Entries = Record<string, Opener & { on: string }>;

/**
 * Where the open page stands in the tab's history. SvelteKit counts it in the
 * state of each entry. Without a count the arrow is a plain link.
 */
export function historyIndex(state: unknown = history.state): number | null {
	const index = (state as Record<string, { historyIndex?: unknown }> | null)?.['sveltekit:metadata']
		?.historyIndex;
	return typeof index === 'number' ? index : null;
}

/** The entries once a new page stands at `index`: what lay ahead in the history is gone. */
export function withOpened(
	entries: Entries,
	index: number,
	on: string,
	from: Opener | null
): Entries {
	const behind = Object.entries(entries).filter(([key]) => Number(key) < index);
	return { ...Object.fromEntries(behind), ...(from && { [index]: { ...from, on } }) };
}

/**
 * What the page at `index` was opened from. Jumps within the page (to a
 * heading) are entries of their own, which SvelteKit does not tell of: the
 * page behind it is then that much further back.
 */
export function openerAt(entries: Entries, index: number, path: string): Opener | null {
	const at = Math.max(
		...Object.keys(entries)
			.map(Number)
			.filter((key) => key <= index)
	);
	const entry = entries[at];
	if (typeof entry?.path !== 'string' || entry.on !== path) return null;
	const { name, y, steps, tab, behind, laid } = entry;
	return {
		path: entry.path,
		name,
		y,
		steps: steps && steps + index - at,
		...(tab && { tab }),
		...(behind && { behind }),
		...(laid && { laid })
	};
}

/** The same with all the pages behind it, each with the one it was opened from. */
export function trailAt(entries: Entries, index: number, path: string): Opener | null {
	const from = openerAt(entries, index, path);
	if (!from || from.steps < 1) return from;
	return { ...from, behind: trailAt(entries, index - from.steps, pathname(from.path)) };
}

const pathname = (path: string) => path.split(/[?#]/)[0];

/**
 * A page opened from one of its own (a home from its moving plan) is a step
 * up, not a step in: its arrow leads on up, as if it was opened by itself.
 */
export function isStepUp(from: string, to: string): boolean {
	return from.startsWith(`${to.replace(/\/$/, '')}/`) && to !== '/';
}

function read(): Entries {
	try {
		const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
		return kept && typeof kept === 'object' ? (kept as Entries) : {};
	} catch {
		return {};
	}
}

/** Call after a new page was opened, not after a step back or forward. Null: from nowhere. */
export function rememberOpened(
	from: Opener | null,
	index = historyIndex(),
	on = location.pathname
) {
	if (index === null) return;
	try {
		sessionStorage.setItem(KEY, JSON.stringify(withOpened(read(), index, pathname(on), from)));
	} catch {
		// Storage is off or full: the arrow is a plain link.
	}
}

/**
 * Call when the app starts on a page. A link tapped before the app had started
 * loads the next page in full: the browser then says which page it was on,
 * and `nameOf` what that page is called.
 */
export function rememberLoaded(
	nameOf: (path: string) => string | null,
	tabOf: (path: string) => Tab | null
) {
	const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	// Not after a reload or a step back, nor in a new tab, which has nothing behind it.
	if (load?.type !== 'navigate' || history.length < 2 || !document.referrer) return;
	const from = new URL(document.referrer);
	const name = nameOf(from.pathname);
	if (name === null || from.origin !== location.origin || from.pathname === location.pathname) {
		return rememberOpened(null);
	}
	// The browser itself keeps how far down that page was.
	rememberOpened({
		path: from.pathname + from.search,
		name,
		y: 0,
		steps: 1,
		tab: tabOf(from.pathname)
	});
}

/** The page the open one was opened from, if any. */
export function openedFrom(): Opener | null {
	const index = historyIndex();
	return index === null ? null : openerAt(read(), index, location.pathname);
}

/** All that lies behind the page at `index`, for its tab to open there again. */
export const trailTo = (index: number, path: string): Opener | null =>
	trailAt(read(), index, pathname(path));

/** A link on the page made it a step back, rather than the arrow or the phone's own way. */
let byLink = false;

/** Steps back to the page a link leads to, when the open page was opened from it. */
export function stepBackTo(path: string): boolean {
	const from = openedFrom();
	const isBehind = from !== null && from.path.split('?')[0] === path;
	// An entry from an earlier visit in the tab can count more steps than there are.
	if (!isBehind || from.steps < 1 || from.steps >= history.length) return false;
	byLink = true;
	history.go(-from.steps);
	return true;
}

/** Whether the page that has just opened was stepped back to by a link; asked once. */
export function cameByLink(): boolean {
	const was = byLink;
	byLink = false;
	return was;
}

export function forgetOpened() {
	try {
		sessionStorage.removeItem(KEY);
	} catch {
		// Storage is off: nothing was kept.
	}
}
