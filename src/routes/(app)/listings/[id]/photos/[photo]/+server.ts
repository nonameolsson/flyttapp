import { error, json } from '@sveltejs/kit';
import { createAdminClient } from '#lib/server/supabase.ts';
import {
	LINK_SECONDS,
	removeQueuedPhotoFiles,
	removeViewingPhoto,
	saveViewingPhoto,
	viewingPhotoLink
} from '#lib/server/viewing-photos.ts';
import { parsePhotoItem } from '#lib/viewing.ts';
import { isJpeg, isPhotoId, MAX_PHOTO_BYTES } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/**
 * One photo from a viewing (issue #193, spec 7.15). The address stays the
 * same while the signed link behind it is new each time, so a page can show
 * the photo without knowing the link. `?size=small` is the one for the grid.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!isPhotoId(params.photo)) error(404, 'Not found');
	const size = url.searchParams.get('size') === 'small' ? 'small' : 'full';
	const link = await viewingPhotoLink(locals.supabase, params.id, params.photo, size);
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

async function readJpeg(file: FormDataEntryValue | null): Promise<Uint8Array> {
	if (!(file instanceof File)) error(400, 'invalid');
	if (file.size > MAX_PHOTO_BYTES) error(413, 'too large');
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!isJpeg(bytes)) error(415, 'not a JPEG');
	return bytes;
}

/**
 * The browser has made both files, `photo` and `small`, and the id, so sending
 * the photo again is safe.
 */
export const PUT: RequestHandler = async ({ request, locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	if (Number(request.headers.get('content-length')) > 2 * MAX_PHOTO_BYTES) error(413, 'too large');
	const form = await request.formData().catch(() => error(400, 'invalid'));
	const files = {
		photo: await readJpeg(form.get('photo')),
		small: await readJpeg(form.get('small'))
	};
	const photo = await saveViewingPhoto(
		locals.supabase,
		params.id,
		params.photo,
		files,
		parsePhotoItem(form.get('item'))
	);
	if (photo === 'full') return json({ problem: 'full' }, { status: 409 });
	if (photo === 'failed') error(500, 'failed');
	return json({ photo });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	if (!(await removeViewingPhoto(locals.supabase, params.id, params.photo))) error(500, 'failed');
	try {
		await removeQueuedPhotoFiles(createAdminClient());
	} catch (err) {
		// The hourly run removes the file instead.
		console.error('Removing viewing photo files failed', err);
	}
	return new Response(null, { status: 204 });
};
