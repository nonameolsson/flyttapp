import { sharedPhoto } from '#lib/server/shared-photo.ts';
import type { RequestHandler } from './$types';

/** A photo on the recap of a move (spec 7.19): only one that the household has put there. */
export const GET: RequestHandler = ({ params, url }) =>
	sharedPhoto(url, params.photo, (admin) =>
		admin.rpc('shared_recap_photo', { p_token: params.token, p_photo: params.photo })
	);
