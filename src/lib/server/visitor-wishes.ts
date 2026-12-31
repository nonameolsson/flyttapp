import type { Cookies } from '@sveltejs/kit';
import { parseWishesText, wishesText, type VisitorWishes } from '#lib/visitor.ts';

/**
 * What a visitor filled in on the public page (spec 7.22), kept for an hour so
 * that the setup wizard can offer it after signing up. An emailed link opened
 * in another browser finds none, and the wizard starts as it always did.
 */
const COOKIE = 'visitor_wishes';

export function rememberVisitorWishes(cookies: Cookies, wishes: VisitorWishes): void {
	cookies.set(COOKIE, wishesText(wishes), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60 * 60
	});
}

export function visitorWishes(cookies: Cookies): VisitorWishes | null {
	return parseWishesText(cookies.get(COOKIE));
}

export function forgetVisitorWishes(cookies: Cookies): void {
	if (cookies.get(COOKIE) !== undefined) cookies.delete(COOKIE, { path: '/' });
}
