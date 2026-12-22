/**
 * Which page each page was opened from, so that the arrow in a phone's top
 * bar can be a real step back, to the same place in the list (top-bar.ts).
 * Kept per entry in the tab's history: it holds however many steps the member
 * goes back, and after a reload. Paths only, in this tab only.
 */

const KEY = 'flyttapp:opened-from';

type Entries = Record<string, string>;

/**
 * Where the open page stands in the tab's history. SvelteKit counts it in the
 * state of each entry. Without a count the arrow is a plain link.
 */
export function historyIndex(state: unknown = history.state): number | null {
	const index = (state as Record<string, { historyIndex?: unknown }> | null)?.['sveltekit:metadata']
		?.historyIndex;
	return typeof index === 'number' ? index : null;
}

/** The entries after a page was opened by a tap: what lay ahead in the history is gone. */
export function withOpened(entries: Entries, index: number, from: string): Entries {
	const behind = Object.entries(entries).filter(([key]) => Number(key) < index);
	return { ...Object.fromEntries(behind), [index]: from };
}

function read(): Entries {
	try {
		const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
		return kept && typeof kept === 'object' ? (kept as Entries) : {};
	} catch {
		return {};
	}
}

/** Call after a new page was opened, not after a step back or forward. */
export function rememberOpened(from: string) {
	const index = historyIndex();
	if (index === null) return;
	try {
		sessionStorage.setItem(KEY, JSON.stringify(withOpened(read(), index, from)));
	} catch {
		// Storage is off or full: the arrow is a plain link.
	}
}

/**
 * Call when the app starts on a page. A link tapped before the app had started
 * loads the next page in full: the browser then says which page it was on.
 */
export function rememberLoaded() {
	const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	// Not after a reload or a step back, nor in a new tab, which has nothing behind it.
	if (load?.type !== 'navigate' || history.length < 2 || !document.referrer) return;
	const from = new URL(document.referrer);
	if (from.origin === location.origin && from.pathname !== location.pathname) {
		rememberOpened(from.pathname);
	}
}

/** The path the open page was opened from, which is then the entry before it. */
export function openedFrom(): string | null {
	const index = historyIndex();
	return index === null ? null : (read()[index] ?? null);
}
