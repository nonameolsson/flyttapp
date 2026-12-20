import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Opens a landlord's vacancy page (issue #51). A notification can only open
 * an address inside the app, so the notice for a changed vacancy page points
 * here, and this sends the member on to the landlord's own page. Only pages
 * an admin stored in the catalog are opened.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const { data, error: loadError } = await locals.supabase
		.from('landlord')
		.select('vacancy_url')
		.eq('id', params.id)
		.maybeSingle();
	if (loadError) {
		console.error('Loading the vacancy page failed', loadError.message);
		error(500, 'Could not load the vacancy page');
	}
	const url = data?.vacancy_url;
	if (!url || !/^https?:\/\//.test(url)) error(404, 'Not found');
	redirect(303, url);
};
