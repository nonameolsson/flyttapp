import { browser } from '$app/env';
import { page } from '$app/state';
import { fresh } from '#lib/optimistic/fresh.ts';
import { Ahead } from './ahead.ts';
import { Awaited } from './awaited.svelte.ts';
import { KeptPages, pageKey } from './kept-pages.ts';

/** How long after a change the pages around are fetched again; a slider saves many times. */
const AFTER_CHANGE_MS = 500;

/** The tapped home that is on its way, while the list shows what it knows of it. */
export const awaited = new Awaited();

const pages = browser
	? new KeptPages({
			fetch: window.fetch.bind(window),
			origin: location.origin,
			awaited,
			onchanged: () => ahead?.soon(AFTER_CHANGE_MS)
		})
	: null;
const ahead: Ahead | null = pages && new Ahead(pages);

/** Puts the kept pages between SvelteKit and the network (`src/hooks.client.ts`). */
export function keepPages() {
	if (!pages) return;
	window.fetch = pages.fetch;
	// Back in the app after a while: what was kept may be too old to show.
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') ahead?.soon();
	});
}

/**
 * After a page opened: when it was shown from memory and the server has news,
 * the page's data is reloaded in place. Then the pages one tap away are fetched.
 */
export async function pageOpened(url: URL) {
	if (!pages) return;
	const key = pageKey(url);
	ahead?.soon();
	if ((await pages.outdated(key)) && pageKey(page.url) === key) await fresh(() => {});
}

/**
 * Reloads the open page's data because the member asked for it, past what is
 * kept in memory. False when the server could not be reached; the page then
 * stays as it is.
 */
export async function reloadPage(): Promise<boolean> {
	if (!pages || !(await pages.reload(new URL(page.url.href)))) return false;
	await fresh(() => {});
	ahead?.soon();
	return true;
}

/** Whether a page can open without asking the server. */
export const inMemory = (url: URL): boolean => pages?.has(pageKey(url)) ?? false;

/** An attachment for a list of homes: their pages are fetched while they are on screen. */
export const homesAhead = (list: HTMLElement) => ahead?.homes(list);
