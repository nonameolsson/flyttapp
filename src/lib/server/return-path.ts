import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { Cookies } from '@sveltejs/kit';
import { safeRedirectPath } from '#lib/auth.ts';
import { sharedListing } from '#lib/listings/paste.ts';

/**
 * Where to go after signing in, when a signed-out member shared a listing to
 * the app (spec 5) or opened a link to a home (spec 7.3) or the code on a moving box (spec 7.19). Kept in a short-lived cookie rather than in the address,
 * so it survives every way to sign in (password, code, emailed link) and the
 * shared text is not repeated in emails or logs. Compressed, since the text
 * travels in the address and a cookie holds only about 4 kB.
 */
const COOKIE = 'return_to';
const MAX_AGE_SECONDS = 60 * 60;
const MAX_COOKIE_CHARS = 3_800;
/** Far more than the longest shared text takes up in an address. */
const MAX_PATH_BYTES = 200_000;

/** A home's own page, and the two under it that a session may end on while they are open. */
const HOME_PATH =
	/^\/listings\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/(?:furniture|move))?$/i;

/** The page of a plan's moving boxes, which the code on a label opens. */
const BOXES_PATH = /^\/listings\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/move\/boxes$/i;

/**
 * Remembers the entry form's address when something was shared to it, a home's
 * page, and a moving box. No other address is kept, and of a query only
 * which box.
 */
export function rememberReturnPath(cookies: Cookies, url: URL): void {
	let path: string;
	if (HOME_PATH.test(url.pathname)) path = url.pathname;
	else if (BOXES_PATH.test(url.pathname)) {
		const box = url.searchParams.get('box') ?? '';
		path = /^(?:\d{1,3}|[0-9a-f-]{36})$/i.test(box) ? `${url.pathname}?box=${box}` : url.pathname;
	} else if (url.pathname === '/listings/new' && sharedListing(url.searchParams))
		path = `${url.pathname}${url.search}`;
	else return;
	rememberPath(cookies, path);
}

/** Remembers one of the app's own addresses, in place of any other. */
export function rememberPath(cookies: Cookies, path: string): void {
	const value = deflateRawSync(path).toString('base64url');
	// Too long even compressed: signing in then lands on the feed, as before.
	if (value.length > MAX_COOKIE_CHARS) return;
	cookies.set(COOKIE, value, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: MAX_AGE_SECONDS
	});
}

/** The remembered address, once; the feed when there is none. */
export function takeReturnPath(cookies: Cookies): string {
	const value = cookies.get(COOKIE);
	if (!value) return '/';
	cookies.delete(COOKIE, { path: '/' });
	try {
		const path = inflateRawSync(Buffer.from(value, 'base64url'), {
			maxOutputLength: MAX_PATH_BYTES
		}).toString('utf8');
		return safeRedirectPath(path);
	} catch {
		return '/';
	}
}
