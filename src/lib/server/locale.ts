import type { Cookies } from '@sveltejs/kit';
import { cookieMaxAge, cookieName } from '#lib/paraglide/runtime.js';
import type { Language } from '#lib/supabase/database.types.ts';

/**
 * Remembers the user's language in the cookie that Paraglide reads first, so
 * the next request renders in that language. The language itself is stored
 * per user in `profile.language`.
 */
export function setLocaleCookie(cookies: Cookies, language: Language) {
	cookies.set(cookieName, language, {
		path: '/',
		maxAge: cookieMaxAge,
		sameSite: 'lax',
		// Paraglide's browser runtime reads this cookie too.
		httpOnly: false
	});
}
