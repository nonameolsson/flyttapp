/**
 * What an error page says: a page that does not exist, a listing that is gone,
 * no connection, or anything else that went wrong. Pure, so it is tested; the
 * pages (src/routes/+error.svelte, src/routes/(app)/+error.svelte) render it
 * with ErrorNotice.svelte.
 */
export type ErrorKind = 'not_found' | 'listing_not_found' | 'offline' | 'failed';

export type ErrorPage = {
	kind: ErrorKind;
	/** Offer to load the page again: pointless when the page does not exist. */
	retry: boolean;
};

/**
 * 401 and 403 read as "not found" too: the app answers 404 for what a user
 * may not see (admin pages, another household's listing), so it never hints
 * that something exists.
 */
export function errorPage(status: number, pathname: string, online = true): ErrorPage {
	if (status === 404 || status === 403 || status === 401) {
		const kind = /^\/listings\/[^/]+\/?$/.test(pathname) ? 'listing_not_found' : 'not_found';
		return { kind, retry: false };
	}
	// A navigation in the browser that failed because the device is offline.
	if (!online) return { kind: 'offline', retry: true };
	return { kind: 'failed', retry: true };
}
