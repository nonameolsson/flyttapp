import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/supabase/database.types.ts';
import type { ViewingPhoto } from '#lib/viewing/photo.ts';

/**
 * The photos of a viewing (issue #193, spec 7.15) in the private bucket
 * `viewing-photos`. As the member, so row-level security keeps rows and files
 * to the household; only removing files takes the admin client.
 */

type Client = SupabaseClient<Database>;

export const PHOTO_BUCKET = 'viewing-photos';
const BUCKET = PHOTO_BUCKET;
/** How long a link to a photo works. */
export const LINK_SECONDS = 600;
/** Rows whose file never came are cleared after this long. */
const UNFINISHED_MS = 24 * 60 * 60 * 1000;
/** Files removed per hourly run; the rest wait for the next one. */
const REMOVED_PER_RUN = 1000;
const REMOVED_PER_CALL = 100;

const COLUMNS = 'id, item, uploaded_by, created_at';

/** The listing's photos, oldest first; null when they could not be read. */
export async function loadViewingPhotos(
	supabase: Client,
	listingId: string
): Promise<ViewingPhoto[] | null> {
	const { data, error } = await supabase
		.from('viewing_photo')
		.select(COLUMNS)
		.eq('listing_id', listingId)
		.not('uploaded_at', 'is', null)
		.order('created_at')
		.order('id');
	if (error) console.error('Loading viewing photos failed', error.code, error.message);
	return data;
}

/**
 * Saves a photo: its row, its two files, and then that they are there. The page
 * sends a photo again when no answer came, so each step may already be done.
 */
export async function saveViewingPhoto(
	supabase: Client,
	listingId: string,
	id: string,
	files: { photo: Uint8Array; small: Uint8Array },
	item: string | null
): Promise<ViewingPhoto | 'full' | 'failed'> {
	const { error: rowError } = await supabase
		.from('viewing_photo')
		.insert({ id, listing_id: listingId, item });
	if (rowError?.message.includes('too_many_photos')) return 'full';
	if (rowError && rowError.code !== '23505') {
		console.error('Adding a viewing photo failed', rowError.code, rowError.message);
		return 'failed';
	}

	const { data: row, error: readError } = await supabase
		.from('viewing_photo')
		.select('path, small_path, uploaded_at')
		.eq('id', id)
		.eq('listing_id', listingId)
		.maybeSingle();
	if (readError || !row) {
		console.error('Reading a new viewing photo failed', readError?.code, readError?.message);
		return 'failed';
	}

	if (!row.uploaded_at && !(await uploadPhotoFiles(supabase, row, files))) return 'failed';

	const { data: saved, error: savedError } = await supabase
		.from('viewing_photo')
		.update({ uploaded_at: row.uploaded_at ?? new Date().toISOString() })
		.eq('id', id)
		.select(COLUMNS)
		.maybeSingle();
	if (savedError || !saved) {
		console.error('Saving a viewing photo failed', savedError?.code, savedError?.message);
		return 'failed';
	}
	return saved;
}

const JPEG = { contentType: 'image/jpeg' };

function isDuplicate(error: { status?: number; statusCode?: string | number }): boolean {
	return error.status === 409 || String(error.statusCode) === '409';
}

/** A photo's two files, at the paths its row names; false when one did not get there. */
export async function uploadPhotoFiles(
	supabase: Client,
	row: { path: string; small_path: string },
	files: { photo: Uint8Array; small: Uint8Array }
): Promise<boolean> {
	const uploads = await Promise.all([
		supabase.storage.from(BUCKET).upload(row.path, files.photo, JPEG),
		supabase.storage.from(BUCKET).upload(row.small_path, files.small, JPEG)
	]);
	for (const { error: fileError } of uploads)
		// 409: the file came the last time, but the answer did not.
		if (fileError && !isDuplicate(fileError)) {
			console.error('Uploading a photo failed', fileError.message);
			return false;
		}
	return true;
}

/** A link to the photo's file that soon stops working, or null when there is none for this member. */
export async function viewingPhotoLink(
	supabase: Client,
	listingId: string,
	id: string,
	size: 'full' | 'small'
): Promise<string | null> {
	const { data: row, error } = await supabase
		.from('viewing_photo')
		.select('path, small_path')
		.eq('id', id)
		.eq('listing_id', listingId)
		.maybeSingle();
	if (error) console.error('Reading a viewing photo failed', error.code, error.message);
	if (!row) return null;
	const { data: link, error: linkError } = await supabase.storage
		.from(BUCKET)
		.createSignedUrl(size === 'small' ? row.small_path : row.path, LINK_SECONDS);
	if (linkError) console.error('Linking to a viewing photo failed', linkError.message);
	return link?.signedUrl ?? null;
}

/** Removes the photo's row, which queues its files; false when that failed. */
export async function removeViewingPhoto(
	supabase: Client,
	listingId: string,
	id: string
): Promise<boolean> {
	const { error } = await supabase
		.from('viewing_photo')
		.delete()
		.eq('id', id)
		.eq('listing_id', listingId);
	if (error) console.error('Removing a viewing photo failed', error.code, error.message);
	return !error;
}

/**
 * Removes the files whose rows are gone: the photo, its listing or its
 * household was removed (`viewing_photo_removal`), also the move-in
 * inspection's, the moving boxes' and the move's photos. Runs after a member removes a photo and every hour,
 * which also takes what failed the last time.
 */
export async function removeQueuedPhotoFiles(
	admin: Client,
	now = new Date()
): Promise<{ removed: number } | { removed: number; error: string }> {
	for (const table of [
		'viewing_photo',
		'inspection_photo',
		'moving_box_photo',
		'move_photo'
	] as const) {
		const { error: staleError } = await admin
			.from(table)
			.delete()
			.is('uploaded_at', null)
			.lt('created_at', new Date(now.getTime() - UNFINISHED_MS).toISOString());
		if (staleError) return failure('Pruning unfinished photos failed', staleError, 0);
	}

	const { data: queued, error } = await admin
		.from('viewing_photo_removal')
		.select('path')
		.order('removed_at')
		.limit(REMOVED_PER_RUN);
	if (error) return failure('Loading removed viewing photos failed', error, 0);

	let removed = 0;
	for (let i = 0; i < queued.length; i += REMOVED_PER_CALL) {
		const paths = queued.slice(i, i + REMOVED_PER_CALL).map((row) => row.path);
		// A file that is already gone is not an error.
		const { error: fileError } = await admin.storage.from(BUCKET).remove(paths);
		if (fileError) return failure('Removing viewing photo files failed', fileError, removed);
		const { error: queueError } = await admin
			.from('viewing_photo_removal')
			.delete()
			.in('path', paths);
		if (queueError) return failure('Pruning removed viewing photos failed', queueError, removed);
		removed += paths.length;
	}
	return { removed };
}

function failure(what: string, error: { message: string }, removed: number) {
	console.error(what, error.message);
	return { removed, error: `${what}: ${error.message}` };
}
