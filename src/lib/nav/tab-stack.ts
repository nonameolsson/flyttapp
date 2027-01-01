import { historyIndex } from './opened-from.ts';

/**
 * On a phone each tab is a stack of pages of its own: the phone's way back
 * leads up in the open tab, as the top bar's arrow does, and never into
 * another tab. The browser has one history for all of them, so only the open
 * tab's pages lie in it. They start at the entry the app was opened on, the
 * base. To change tab is to go back to the base and put the other tab's page
 * in its place (the (app) layout), and then to lay the pages that were behind it
 * there again, one each time the one in front of it is opened.
 */

const KEY = 'flyttapp:tab-base';

/** `path`: the page at the base, with its query as the member left it. */
type Base = { index: number; path: string };

/** How many entries the open page lies above the base; null when that cannot be told. */
export function stepsAbove(
	base: Base | null,
	index: number | null,
	entries: number
): number | null {
	if (!base || index === null) return null;
	const steps = index - base.index;
	// A page that was loaded in full counts from another number.
	return steps >= 0 && steps < entries ? steps : null;
}

export function readBase(): Base | null {
	try {
		const base = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Base> | null;
		return typeof base?.index === 'number' && typeof base.path === 'string' ? (base as Base) : null;
	} catch {
		return null;
	}
}

export function rememberBase(base: Base) {
	try {
		sessionStorage.setItem(KEY, JSON.stringify(base));
	} catch {
		// Storage is off or full: the tabs then share one history.
	}
}

export function forgetBase() {
	try {
		sessionStorage.removeItem(KEY);
	} catch {
		// Storage is off: nothing was kept.
	}
}

/** Whether a tap on the open tab can step back to the page at the base: the tab's start, filters and all. */
export function isStart(path: string, start: string): boolean {
	const { pathname, searchParams } = new URL(path, 'http://x');
	// The feed's other views have an arrow to its start.
	return pathname === start && !searchParams.has('view') && !searchParams.has('compare');
}

/** Goes `steps` back. Resolves once the browser is there, before the page it stepped to can show. */
export function stepBack(steps: number): Promise<void> {
	if (steps === 0) return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(late);
			removeEventListener('popstate', done);
			resolve();
		};
		const late = setTimeout(done, 500);
		addEventListener('popstate', done);
		history.go(-steps);
	});
}

const METADATA = 'sveltekit:metadata';

/**
 * Turns the open entry into one for `path`, for a new one to be put on top of
 * it. It gets a navigation number of its own, or SvelteKit would take the step
 * back to it for one within the page. False when the entry is not SvelteKit's.
 */
export function turnInto(path: string): boolean {
	const state = history.state as Record<string, Record<string, unknown>> | null;
	const metadata = state?.[METADATA];
	if (historyIndex() === null || typeof metadata?.navigationIndex !== 'number') return false;
	const entry = { ...metadata, navigationIndex: metadata.navigationIndex - 1, pageUrl: undefined };
	history.replaceState({ ...state, [METADATA]: entry }, '', path);
	return true;
}
