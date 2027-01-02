import { error, json } from '@sveltejs/kit';
import { parseTakenAt } from '#lib/inspection.ts';
import { rememberSender, senderOf } from '#lib/server/helper-link.ts';
import {
	friendPhotoLink,
	removeFiles,
	removeFriendPhoto,
	saveFriendPhoto,
	type PhotoRefusal
} from '#lib/server/move-photos.ts';
import { readJpeg } from '#lib/server/photo-upload.ts';
import { SHARED_HEADERS } from '#lib/server/shared-link.ts';
import { createAdminClient } from '#lib/server/supabase.ts';
import { isPhotoId, MAX_PHOTO_BYTES } from '#lib/viewing/photo.ts';
import type { RequestHandler } from './$types';

/**
 * A photo that a friend sends to who moves (issue #436, spec 7.19). No sign-in: the token
 * is the key to send, and a cookie of this browser to see or remove what it has sent.
 */

/** 410 and 409 are what the browser's queue knows; after the others it tries again. */
const STATUS: Record<PhotoRefusal, number> = {
	closed: 410,
	full: 409,
	busy: 429,
	invalid: 415,
	failed: 500
};

export const PUT: RequestHandler = async ({ cookies, params, request }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	const length = Number(request.headers.get('content-length'));
	// The browser makes a small one too, which is made here instead.
	if (!length || length > 2 * MAX_PHOTO_BYTES) error(413, 'too large');
	const sender = senderOf(cookies) ?? crypto.randomUUID();
	const problem = await saveFriendPhoto(
		createAdminClient(),
		{ token: params.token, sender, id: params.photo },
		async () => {
			const form = await request.formData().catch(() => error(400, 'invalid'));
			return {
				sent: await readJpeg(form.get('photo')),
				takenAt: parseTakenAt(form.get('taken'))
			};
		}
	);
	if (problem) return json({ problem }, { status: STATUS[problem], headers: SHARED_HEADERS });
	rememberSender(cookies, sender);
	return json({ photo: { id: params.photo } }, { headers: SHARED_HEADERS });
};

/** Only the browser that sent it, also once the link has ended. */
export const GET: RequestHandler = async ({ cookies, params, url }) => {
	const sender = senderOf(cookies);
	if (!sender || !isPhotoId(params.photo)) error(404, 'Not found');
	const size = url.searchParams.get('size') === 'small' ? 'small' : 'full';
	const location = await friendPhotoLink(createAdminClient(), sender, params.photo, size);
	if (!location) error(404, 'Not found');
	return new Response(null, { status: 302, headers: { ...SHARED_HEADERS, location } });
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	if (!isPhotoId(params.photo)) error(400, 'invalid');
	const sender = senderOf(cookies);
	if (sender) {
		if (!(await removeFriendPhoto(createAdminClient(), sender, params.photo))) error(500, 'failed');
		await removeFiles();
	}
	return new Response(null, { status: 204, headers: SHARED_HEADERS });
};
