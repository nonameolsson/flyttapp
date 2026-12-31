import { error, json, redirect } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { HOME_LINK_DAYS, homeLinkName } from '#lib/shortlist.ts';
import type { RequestHandler } from './$types';

/**
 * The link to a page with only this home, for someone without an account (spec
 * 7.3). Sent as a form ("See the page"), it opens the page.
 */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
	const language = getLocale();
	const { data: listing, error: loadError } = await locals.supabase
		.from('listing')
		.select('address, type')
		.eq('id', params.id)
		.maybeSingle();
	// An invalid id is not a server error.
	if (loadError && loadError.code !== '22P02') {
		console.error('Loading the home to share failed', loadError.code);
		error(500, 'The link could not be made');
	}
	if (!listing) error(404, 'Not found');

	const { data: token, error: shareError } = await locals.supabase.rpc('share_home', {
		p_listing_id: params.id,
		p_name: homeLinkName(listing, language),
		p_language: language,
		p_days: HOME_LINK_DAYS
	});
	if (shareError) {
		console.error('Sharing a home failed', shareError.code, shareError.message);
		error(500, 'The link could not be made');
	}
	const page = new URL(`/homes/${token}`, url.origin).href;
	if (request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
		redirect(303, page);
	return json({ url: page });
};
