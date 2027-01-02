import { error } from '@sveltejs/kit';
import { removeFiles, sortPhotos } from '#lib/server/move-photos.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/** As many as a move has room for. */
const MOST = 200;

/** Saves or removes the photos a member has in front of them, never any that came since. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const body: unknown = await request.json().catch(() => null);
	const { ids, what } = (body ?? {}) as { ids?: unknown; what?: unknown };
	if (
		(what !== 'save' && what !== 'remove') ||
		!Array.isArray(ids) ||
		ids.length === 0 ||
		ids.length > MOST ||
		!ids.every((id) => typeof id === 'string' && isPhotoId(id))
	)
		error(400, 'invalid');
	if (!(await sortPhotos(locals.supabase, ids, what))) error(500, 'failed');
	if (what === 'remove') await removeFiles();
	return new Response(null, { status: 204 });
};
