import { error, json } from '@sveltejs/kit';
import { parseTakenAt } from '#lib/inspection.ts';
import { movePhotoLink, removeFiles, saveMovePhoto, sortPhotos } from '#lib/server/move-photos.ts';
import { readPhotoForm } from '#lib/server/photo-upload.ts';
import { LINK_SECONDS } from '#lib/server/viewing-photos.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/** One photo of the move (issue #436), at an address that stays the same, as the viewing's. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!isPhotoId(params.photo)) error(404, 'Not found');
	const size = url.searchParams.get('size') === 'small' ? 'small' : 'full';
	const location = await movePhotoLink(locals.supabase, params.photo, size);
	if (!location) error(404, 'Not found');
	return new Response(null, {
		status: 302,
		// Reused for as long as the link works, with a minute to spare.
		headers: { location, 'cache-control': `private, max-age=${LINK_SECONDS - 60}` }
	});
};

/** A member's own. The browser has made both files and the id, so sending it again is safe. */
export const PUT: RequestHandler = async ({ request, locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	const { form, files } = await readPhotoForm(request);
	const photo = await saveMovePhoto(
		locals.supabase,
		params.id,
		params.photo,
		files,
		parseTakenAt(form.get('taken'))
	);
	if (photo === 'full') return json({ problem: 'full' }, { status: 409 });
	if (photo === 'gone') return json({ problem: 'gone' }, { status: 410 });
	if (photo === 'failed') error(500, 'failed');
	return json({ photo });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	if (!(await sortPhotos(locals.supabase, [params.photo], 'remove'))) error(500, 'failed');
	await removeFiles();
	return new Response(null, { status: 204 });
};
