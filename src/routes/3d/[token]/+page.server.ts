import { error } from '@sveltejs/kit';
import { formatLongDate } from '#lib/finance/summary.ts';
import { sharedHome } from '#lib/model-link.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { isLinkPreview } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** A home in 3D shared by link (spec 7.21). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({ locals, params, request, setHeaders, url }) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_model', {
		p_token: params.token,
		p_log: !isLinkPreview(request.headers.get('user-agent') ?? '')
	});
	if (rpcError) {
		console.error('Shared 3D view failed', rpcError.message);
		error(500, 'The home could not be loaded');
	}
	return {
		link: data && {
			name: data.name,
			greeting: data.greeting,
			locale: data.language,
			until: formatLongDate(data.expires_at, data.language),
			ad: data.ad,
			shown: sharedHome(data.model, data.ratio, data.language)
		},
		// A link preview shows the app's own icon, never the home.
		preview: new URL('/icons/icon-512.png', url.origin).href
	};
};
