import { error } from '@sveltejs/kit';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { PHOTO_BUCKET } from '#lib/server/viewing-photos.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/** How long the address in Storage works: long enough to fetch the photo once. */
const LINK_SECONDS = 60;

/**
 * One of the household's own photos on a home's shared page (spec 7.3). No
 * sign-in: the token is the key, and the database says whether that link shows
 * this photo. `?size=small` is the one for the page, as in the app.
 */
export const GET: RequestHandler = async ({ params, url }) => {
	if (!isPhotoId(params.photo)) error(404, 'Not found');
	const admin = createAdminClient();
	const { data, error: readError } = await admin.rpc('shared_home_photo', {
		p_token: params.token,
		p_photo: params.photo
	});
	if (readError) {
		console.error('Finding a shared photo failed', readError.code, readError.message);
		error(500, 'The photo could not be loaded');
	}
	const photo = data[0];
	if (!photo) error(404, 'Not found');

	const { data: link, error: linkError } = await admin.storage
		.from(PHOTO_BUCKET)
		.createSignedUrl(
			url.searchParams.get('size') === 'small' ? photo.small_path : photo.path,
			LINK_SECONDS
		);
	if (linkError) {
		console.error('Linking to a shared photo failed', linkError.message);
		error(500, 'The photo could not be loaded');
	}
	// Never kept: a link that is turned off shows no photo from then on.
	return new Response(null, {
		status: 302,
		headers: { ...SHARED_HEADERS, location: link.signedUrl }
	});
};
