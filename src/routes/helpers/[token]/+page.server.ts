import { error } from '@sveltejs/kit';
import { COPY_HEADER } from '#lib/helpers/copy.ts';
import { rememberHelperLink, sharedHelperPage } from '#lib/server/helper-link.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { isLinkPreview } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** Where the moving boxes go, for those who help (spec 7.19). No sign-in; the token is the key. */
export const load: PageServerLoad = async (event) => {
	const { cookies, locals, params, request, setHeaders, url } = event;
	setHeaders(SHARED_HEADERS);

	const seen =
		!request.headers.has(COPY_HEADER) && !isLinkPreview(request.headers.get('user-agent') ?? '');
	const link = await sharedHelperPage(event, params.token, seen);
	if (link === undefined) error(500, 'The page could not be loaded');
	// A member's label opens the box itself.
	if (link && !locals.user) rememberHelperLink(cookies, params.token);
	return {
		link,
		/** When this was so: the page can be opened again without reception. */
		at: new Date().toISOString(),
		/** A member has the boxes' own page. */
		keep: !locals.user,
		// A link preview shows the app's own icon.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};
