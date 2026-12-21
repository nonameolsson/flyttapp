import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { Cookies } from '@sveltejs/kit';
import { safeRedirectPath } from '#lib/auth.ts';
import { sharedListing } from '#lib/listings/paste.ts';

/**
 * Where to go after signing in, when a signed-out member shared a listing to
 * the app (spec 5). Kept in a short-lived cookie rather than in the address,
 * so it survives every way to sign in (password, code, emailed link) and the
 * shared text is not repeated in emails or logs. Compressed, since the text
 * travels in the address and a cookie holds only about 4 kB.
 */
const COOKIE = 'return_to';
const MAX_AGE_SECONDS = 60 * 60;
const MAX_COOKIE_CHARS = 3_800;
/** Far more than the longest shared text takes up in an address. */
const MAX_PATH_BYTES = 200_000;

/** Remembers the entry form's address when something was shared to it. */
export function rememberSharedListing(cookies: Cookies, url: URL): void {
	if (url.pathname !== '/listings/new' || !sharedListing(url.searchParams)) return;
	const value = deflateRawSync(`${url.pathname}${url.search}`).toString('base64url');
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
