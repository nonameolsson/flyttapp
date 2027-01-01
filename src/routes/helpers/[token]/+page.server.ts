import { error } from '@sveltejs/kit';
import { helperPage } from '#lib/helper-link.ts';
import { rememberHelperLink } from '#lib/server/helper-link.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { isLinkPreview } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** Where the moving boxes go, for those who help (spec 7.19). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({
	cookies,
	locals,
	params,
	request,
	setHeaders,
	url
}) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_helper_page', {
		p_token: params.token,
		p_log: !isLinkPreview(request.headers.get('user-agent') ?? '')
	});
	if (rpcError) {
		console.error('Helper page failed', rpcError.message);
		error(500, 'The page could not be loaded');
	}
	// A member's label opens the box itself.
	if (data && !locals.user) rememberHelperLink(cookies, params.token);
	return {
		link: data && { locale: data.language, shown: helperPage(data, data.language) },
		// A link preview shows the app's own icon.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};
