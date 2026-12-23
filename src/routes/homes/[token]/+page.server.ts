import { error } from '@sveltejs/kit';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { buildShortlist, isLinkPreview } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** A shared list of homes (spec 7.3). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({ locals, params, request, setHeaders, url }) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_shortlist', {
		p_token: params.token,
		p_log: !isLinkPreview(request.headers.get('user-agent') ?? '')
	});
	if (rpcError) {
		console.error('Shared list failed', rpcError.message);
		error(500, 'The list could not be loaded');
	}
	return {
		doc: data ? buildShortlist(data) : null,
		// A link preview shows the app's own icon, never a home's photo.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};
