import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import { isPhotoId } from '#lib/viewing/photo.ts';
import { SHARED_HEADERS } from './shared-link.ts';
import { createAdminClient } from './supabase.ts';
import { PHOTO_BUCKET } from './viewing-photos.ts';

type Client = SupabaseClient<Database>;

/** How long the address in Storage works: long enough to fetch the photo once. */
const SHARED_SECONDS = 60;

/**
 * Answers with one of the household's own photos on a page shared by link: an address in
 * Storage that works for a minute. `find` asks the database whether that link shows it.
 */
export async function sharedPhoto(
	url: URL,
	photo: string,
	find: (admin: Client) => PromiseLike<{
		data: { path: string; small_path: string }[] | null;
		error: { code?: string; message: string } | null;
	}>
): Promise<Response> {
	if (!isPhotoId(photo)) error(404, 'Not found');
	const admin = createAdminClient();
	const { data, error: readError } = await find(admin);
	if (readError) {
		console.error('Finding a shared photo failed', readError.code, readError.message);
		error(500, 'The photo could not be loaded');
	}
	const files = data?.[0];
	if (!files) error(404, 'Not found');

	const { data: link, error: linkError } = await admin.storage
		.from(PHOTO_BUCKET)
		.createSignedUrl(
			url.searchParams.get('size') === 'small' ? files.small_path : files.path,
			SHARED_SECONDS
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
}
