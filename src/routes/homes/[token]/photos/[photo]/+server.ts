import { sharedPhoto } from '#lib/server/shared-photo.ts';
import type { RequestHandler } from './$types';

/**
 * One of the household's own photos on a home's shared page (spec 7.3). No
 * sign-in: the token is the key, and the database says whether that link shows
 * this photo. `?size=small` is the one for the page, as in the app.
 */
export const GET: RequestHandler = ({ params, url }) =>
	sharedPhoto(url, params.photo, (admin) =>
		admin.rpc('shared_home_photo', { p_token: params.token, p_photo: params.photo })
	);
