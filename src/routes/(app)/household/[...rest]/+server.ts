import { error, redirect } from '@sveltejs/kit';
import { movedHouseholdPath } from '#lib/legacy-routes.ts';
import type { RequestHandler } from './$types';

/**
 * The old household addresses (before the app was regrouped by task) redirect
 * permanently to where their pages live now. The query string comes along.
 */
export const GET: RequestHandler = ({ params, url }) => {
	const target = movedHouseholdPath(params.rest);
	if (target === null) error(404, 'Not found');
	redirect(308, `${target}${url.search}`);
};
