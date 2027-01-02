import type { SupabaseClient } from '@supabase/supabase-js';
import type { MovePhoto } from '#lib/memories.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { createAdminClient } from './supabase.ts';
import {
	LINK_SECONDS,
	PHOTO_BUCKET,
	removeQueuedPhotoFiles,
	uploadPhotoFiles
} from './viewing-photos.ts';

/**
 * Photos of a move (issue #436, spec 7.19). The members' are saved as their other photos,
 * as the member. A friend has no account, so theirs take the admin client, and the
 * database says whether the link still takes photos and how many.
 */

type Client = SupabaseClient<Database>;
type Files = { photo: Uint8Array; small: Uint8Array };
type Size = 'full' | 'small';

export const MOVE_PHOTO_COLUMNS =
	'id, link_id, from_friend, uploaded_by, taken_at, saved_at, created_at';

const logged = (what: string, error: { code?: string; message: string }) =>
	console.error(`${what} failed`, error.code, error.message);

const LONGEST_SIDE = 1600;
const SMALL_SIDE = 480;
/** What the page sends is far smaller: a small file can hide a huge picture. */
const MOST_PIXELS = 4096 * 4096;

/**
 * Both files, drawn anew from what was sent. Nothing but the picture itself is left: not
 * where it was taken, and nothing that only looked like one. Null for what is no picture.
 */
export async function remade(sent: Uint8Array): Promise<Files | null> {
	const { default: sharp } = await import('sharp');
	try {
		const picture = sharp(sent, { limitInputPixels: MOST_PIXELS, failOn: 'error' })
			.autoOrient()
			.flatten({ background: 'white' });
		const jpeg = (side: number, quality: number) =>
			picture
				.clone()
				.resize(side, side, { fit: 'inside', withoutEnlargement: true })
				.jpeg({ quality })
				.toBuffer();
		const [photo, small] = await Promise.all([jpeg(LONGEST_SIDE, 82), jpeg(SMALL_SIDE, 76)]);
		return { photo, small };
	} catch {
		return null;
	}
}

/** Why a friend's photo was not saved; `invalid` is no picture. */
export type PhotoRefusal = 'closed' | 'full' | 'busy' | 'invalid' | 'failed';
const REFUSED: Record<string, PhotoRefusal> = {
	photos_closed: 'closed',
	too_many_photos: 'full',
	photos_busy: 'busy'
};

/** Saves a friend's photo; null when it is there. `read` runs only once it has a place. */
export async function saveFriendPhoto(
	admin: Client,
	{ token, sender, id }: { token: string; sender: string; id: string },
	read: () => Promise<{ sent: Uint8Array; takenAt: string | null }>
): Promise<PhotoRefusal | null> {
	const { data: place, error } = await admin.rpc('reserve_move_photo', {
		p_token: token,
		p_guest: sender,
		p_id: id
	});
	if (error) {
		const known = REFUSED[error.message];
		if (!known) logged('Finding a place for a photo of a move', error);
		return known ?? 'failed';
	}
	// Sent again because the answer did not arrive.
	if (place.done) return null;

	const { sent, takenAt } = await read();
	const files = await remade(sent);
	if (!files) {
		await removeFriendPhoto(admin, sender, id);
		return 'invalid';
	}
	if (!(await uploadPhotoFiles(admin, place, files))) return 'failed';
	const { data: saved, error: saveError } = await admin
		.from('move_photo')
		.update({ uploaded_at: new Date().toISOString(), taken_at: takenAt })
		.eq('id', id)
		.eq('guest_id', sender)
		.select('id')
		.maybeSingle();
	if (saveError) logged('Saving a photo of a move', saveError);
	if (saved) return null;
	// No row: removed while it was on its way, perhaps before its files came.
	if (!saveError) await admin.storage.from(PHOTO_BUCKET).remove([place.path, place.small_path]);
	return saveError ? 'failed' : 'closed';
}

/** What this browser has sent through the link; none when it cannot be said. */
export async function sentPhotos(token: string, sender: string): Promise<string[]> {
	const { data, error } = await createAdminClient().rpc('sent_move_photos', {
		p_token: token,
		p_guest: sender
	});
	if (error) logged('Reading what a friend has sent', error);
	return data ?? [];
}

/** Removes a friend's own photo, whatever has become of the link. */
export async function removeFriendPhoto(
	admin: Client,
	sender: string,
	id: string
): Promise<boolean> {
	const { error } = await admin.from('move_photo').delete().eq('id', id).eq('guest_id', sender);
	if (error) logged('Removing a photo of a move', error);
	return !error;
}

async function linkTo(
	client: Client,
	row: { path: string; small_path: string } | null,
	size: Size
): Promise<string | null> {
	if (!row) return null;
	const { data, error } = await client.storage
		.from(PHOTO_BUCKET)
		.createSignedUrl(size === 'small' ? row.small_path : row.path, LINK_SECONDS);
	if (error) console.error('Linking to a photo of a move failed', error.message);
	return data?.signedUrl ?? null;
}

/** A link to a friend's own photo that soon stops working. */
export async function friendPhotoLink(admin: Client, sender: string, id: string, size: Size) {
	const { data, error } = await admin
		.from('move_photo')
		.select('path, small_path')
		.eq('id', id)
		.eq('guest_id', sender)
		.maybeSingle();
	if (error) logged('Reading a photo of a move', error);
	return linkTo(admin, data, size);
}

/** The same to a photo of the member's own household. */
export async function movePhotoLink(supabase: Client, id: string, size: Size) {
	const { data, error } = await supabase
		.from('move_photo')
		.select('path, small_path')
		.eq('id', id)
		.maybeSingle();
	if (error) logged('Reading a photo of a move', error);
	return linkTo(supabase, data, size);
}

/** Saves a member's own photo: its row, its two files, and then that they are there. */
export async function saveMovePhoto(
	supabase: Client,
	listingId: string,
	id: string,
	files: Files,
	takenAt: string | null
): Promise<MovePhoto | 'full' | 'gone' | 'failed'> {
	const { data: plan, error: planError } = await supabase
		.from('move_plan')
		.select('id')
		.eq('listing_id', listingId)
		.maybeSingle();
	if (planError) {
		logged('Reading the plan for a photo', planError);
		return 'failed';
	}
	if (!plan) return 'gone';
	const { error: rowError } = await supabase
		.from('move_photo')
		.insert({ id, plan_id: plan.id, ...(takenAt ? { taken_at: takenAt } : {}) });
	if (rowError?.message.includes('too_many_photos')) return 'full';
	if (rowError && rowError.code !== '23505') {
		logged('Adding a photo of a move', rowError);
		return 'failed';
	}
	const { data: row, error: readError } = await supabase
		.from('move_photo')
		.select('path, small_path, uploaded_at')
		.eq('id', id)
		.eq('plan_id', plan.id)
		.maybeSingle();
	if (readError || !row) {
		if (readError) logged('Reading a new photo of a move', readError);
		return 'failed';
	}
	if (!row.uploaded_at && !(await uploadPhotoFiles(supabase, row, files))) return 'failed';
	const { data: saved, error: saveError } = await supabase
		.from('move_photo')
		.update({ uploaded_at: row.uploaded_at ?? new Date().toISOString() })
		.eq('id', id)
		.select(MOVE_PHOTO_COLUMNS)
		.maybeSingle();
	if (saveError) logged('Saving a photo of a move', saveError);
	return saved ?? 'failed';
}

/** Keeps friends' photos, or deletes them; false when that failed. Row-level security says whose. */
export async function sortPhotos(
	supabase: Client,
	ids: readonly string[],
	what: 'save' | 'remove'
): Promise<boolean> {
	const photos = supabase.from('move_photo');
	const { error } = await (
		what === 'save' ? photos.update({ saved_at: new Date().toISOString() }) : photos.delete()
	).in('id', [...ids]);
	if (error) logged(`Trying to ${what} photos of a move`, error);
	return !error;
}

/** After a removal. What fails is removed by the hourly run instead. */
export async function removeFiles(): Promise<void> {
	try {
		await removeQueuedPhotoFiles(createAdminClient());
	} catch (err) {
		console.error('Removing photo files of a move failed', err);
	}
}
