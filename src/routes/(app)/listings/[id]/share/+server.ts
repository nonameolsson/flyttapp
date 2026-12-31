import { error, json, redirect } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { shareHome } from '#lib/server/share-home.ts';
import type { RequestHandler } from './$types';

/**
 * The link to a page with only this home, for someone without an account (spec
 * 7.3). Sent as a form ("See the page"), it opens the page.
 */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
	const shared = await shareHome(locals.supabase, params.id, getLocale());
	if (!shared.ok) error(shared.status, 'The link could not be made');
	const page = new URL(`/homes/${shared.token}`, url.origin).href;
	if (request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
		redirect(303, page);
	return json({ url: page });
};
