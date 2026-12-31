import { error, json } from '@sveltejs/kit';
import { parseTakenAt } from '#lib/inspection.ts';
import { boxPhotoLink, removeBoxPhoto, saveBoxPhoto } from '#lib/server/moving-boxes.ts';
import { readPhotoForm } from '#lib/server/photo-upload.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { LINK_SECONDS, removeQueuedPhotoFiles } from '#lib/server/viewing-photos.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/**
 * One photo of what is in a moving box (issue #354), at an address that stays
 * the same while the signed link behind it is new each time, as the viewing's.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!isPhotoId(params.photo)) error(404, 'Not found');
	const size = url.searchParams.get('size') === 'small' ? 'small' : 'full';
	const link = await boxPhotoLink(locals.supabase, params.photo, size);
	if (!link) error(404, 'Not found');
	return new Response(null, {
		status: 302,
		headers: {
			location: link,
			// Reused for as long as the link works, with a minute to spare.
			'cache-control': `private, max-age=${LINK_SECONDS - 60}`
		}
	});
};

/** The browser has made both files and the id, so sending the photo again is safe. */
export const PUT: RequestHandler = async ({ request, locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	const { form, files } = await readPhotoForm(request);
	const box = form.get('item');
	// The page sends no box when it has been removed.
	if (typeof box !== 'string' || !isPhotoId(box)) return json({ problem: 'gone' }, { status: 410 });
	const photo = await saveBoxPhoto(
		locals.supabase,
		params.photo,
		files,
		box,
		parseTakenAt(form.get('taken'))
	);
	if (photo === 'full') return json({ problem: 'full' }, { status: 409 });
	if (photo === 'gone') return json({ problem: 'gone' }, { status: 410 });
	if (photo === 'failed') error(500, 'failed');
	return json({ photo });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	if (!(await removeBoxPhoto(locals.supabase, params.photo))) error(500, 'failed');
	try {
		await removeQueuedPhotoFiles(createAdminClient());
	} catch (err) {
		// The hourly run removes the file instead.
		console.error('Removing photo files of a moving box failed', err);
	}
	return new Response(null, { status: 204 });
};
