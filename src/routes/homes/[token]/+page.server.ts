import { error } from '@sveltejs/kit';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { buildShortlist } from '#lib/shortlist.ts';
import type { PageServerLoad } from './$types';

/** A shared list of homes (spec 7.3). No sign-in; the token is the key. */
export const load: PageServerLoad = async ({ locals, params, setHeaders }) => {
	setHeaders(SHARED_HEADERS);

	const { data, error: rpcError } = await locals.supabase.rpc('shared_shortlist', {
		p_token: params.token
	});
	if (rpcError) {
		console.error('Shared list failed', rpcError.message);
		error(500, 'The list could not be loaded');
	}
	return { doc: data ? buildShortlist(data) : null };
};
