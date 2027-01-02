import { error } from '@sveltejs/kit';
import { formatLongDate } from '#lib/finance/summary.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { isLinkPreview } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** The recap of a move, shared by link (spec 7.19, issue #436). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({ locals, params, request, setHeaders, url }) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_move_recap', {
		p_token: params.token,
		p_log: !isLinkPreview(request.headers.get('user-agent') ?? '')
	});
	if (rpcError) {
		console.error('The recap of a move failed', rpcError.message);
		error(500, 'The photos could not be loaded');
	}
	return {
		recap: data && {
			locale: data.language,
			greeting: data.greeting ?? '',
			photos: data.photos,
			cover: data.cover,
			numbers: data.numbers,
			until: formatLongDate(data.expires_at, data.language)
		},
		token: params.token,
		// A link preview shows the app's own icon, never a photo.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};
