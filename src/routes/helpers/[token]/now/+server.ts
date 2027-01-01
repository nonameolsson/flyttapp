import { error, json } from '@sveltejs/kit';
import { sharedHelperPage } from '#lib/server/helper-link.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import type { RequestHandler } from './$types';

/** The helpers' page as it is now, for one that is open already: not a new view. */
export const GET: RequestHandler = async (event) => {
	const link = await sharedHelperPage(event, event.params.token, false);
	if (link === undefined) error(500, 'The page could not be loaded');
	return json(link, { headers: SHARED_HEADERS });
};
