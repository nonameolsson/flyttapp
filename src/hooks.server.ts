import { json, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { sequence } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { asksForData, isPublicPath } from '#lib/auth.ts';
import { startupLinks } from '#lib/install/startup-images.ts';
import { PRINT_COOKIE, printCookie } from '#lib/plan-print.ts';
import { helperPathFor, signInPath } from '#lib/server/helper-link.ts';
import { rememberReturnPath } from '#lib/server/return-path.ts';
import { createUserClient } from '#lib/server/supabase.ts';
import { SHELL_COLORS, THEME_COOKIE, themeOrDefault } from '#lib/theme/theme.ts';

const STARTUP_LINKS = startupLinks();

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		// The colour scheme is per device (settings > device); the first paint uses it.
		const theme = themeOrDefault(event.cookies.get(THEME_COOKIE));
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
						.replace('%theme%', theme)
						.replace('%theme.light%', SHELL_COLORS[theme].light)
						.replace('%theme.dark%', SHELL_COLORS[theme].dark)
						.replace('%startup.images%', STARTUP_LINKS)
			}
		);
	});

const handleSupabase: Handle = async ({ event, resolve }) => {
	event.locals.supabase = createUserClient(event.cookies);

	// getClaims() verifies the session token, unlike getSession(), which only reads the cookie.
	const { data } = await event.locals.supabase.auth.getClaims();
	const claims = data?.claims;
	event.locals.user = claims?.sub ? { id: claims.sub, email: claims.email ?? '' } : null;

	return resolve(event, {
		filterSerializedResponseHeaders: (name) =>
			name === 'content-range' || name === 'x-supabase-api-version'
	});
};

const handleAuthGuard: Handle = async ({ event, resolve }) => {
	if (!event.locals.user && !isPublicPath(event.url.pathname)) {
		// A download would save the sign-in page as the file: the page is told instead.
		if (event.route.id === '/(app)/listings/[id]/furniture/print.pdf') {
			const said = printCookie(event.url.searchParams.get('ask'), 'signed_out');
			return new Response(null, {
				status: 401,
				headers: said
					? {
							'set-cookie': event.cookies.serialize(PRINT_COOKIE, said, {
								path: '/',
								httpOnly: false,
								maxAge: 60
							})
						}
					: {}
			});
		}
		if (!event.isDataRequest && asksForData(event.request))
			return json({ problem: 'signed_out' }, { status: 401 });
		// Something shared to the app, or a home a link leads to, is still there
		// after signing in (spec 5, 7.3). Pages fetched ahead are not asked for.
		if (event.request.method === 'GET' && !event.isDataRequest) {
			rememberReturnPath(event.cookies, event.url);
			// A helper's phone is told the box's room instead (spec 7.19).
			const help = await helperPathFor(event);
			if (help) redirect(303, help);
		}
		// Someone new meets the public page (spec 7.22). A member whose session ran
		// out while the app was open asks for data, and signs in again.
		redirect(
			303,
			event.url.pathname === '/' && !event.isDataRequest ? '/welcome' : signInPath(event.url)
		);
	}
	if (event.locals.user && event.url.pathname === '/login') {
		redirect(303, '/');
	}
	return resolve(event);
};

// Prerendering (the offline page) has no session and may have no Supabase
// settings, so it gets language and theme only; its pages hold no personal data.
export const handle: Handle = building
	? handleParaglide
	: sequence(handleParaglide, handleSupabase, handleAuthGuard);
