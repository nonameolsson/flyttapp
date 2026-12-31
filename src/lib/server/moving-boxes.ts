import type { SupabaseClient } from '@supabase/supabase-js';
import type {
	BoxChange,
	BoxesState,
	BoxPhoto,
	MovingBox,
	OtherContents
} from '#lib/moving-boxes.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { LINK_SECONDS, PHOTO_BUCKET, uploadPhotoFiles } from './viewing-photos.ts';

/**
 * The boxes of a moving plan (issue #354, spec 7.19), always with the member's
 * own client: RLS keeps rows and files to the household, and the database says
 * who changed what and when.
 */

type Client = SupabaseClient<Database>;

const BOX_COLUMNS =
	'id, number, room, contents, fragile, heavy, open_first, updated_by, updated_at';
const PHOTO_COLUMNS = 'id, box_id, taken_at, uploaded_by';

function logged(what: string, error: { code?: string; message: string }) {
	console.error(`${what} failed`, error.code, error.message);
}

/** The id of the listing's moving plan; null when it has none, undefined when it could not be read. */
export async function planOf(
	supabase: Client,
	listingId: string
): Promise<string | null | undefined> {
	const { data, error } = await supabase
		.from('move_plan')
		.select('id')
		.eq('listing_id', listingId)
		.maybeSingle();
	// An invalid id is no listing, and so has no plan.
	if (error && error.code !== '22P02') {
		logged('Reading a moving plan', error);
		return undefined;
	}
	return data?.id ?? null;
}

export async function loadBoxRows(supabase: Client, planId: string): Promise<MovingBox[] | null> {
	const { data, error } = await supabase
		.from('moving_box')
		.select(BOX_COLUMNS)
		.eq('plan_id', planId)
		.order('number');
	if (error) logged('Loading moving boxes', error);
	return data;
}

export async function loadBoxes(supabase: Client, planId: string): Promise<BoxesState | null> {
	const [boxes, photos] = await Promise.all([
		loadBoxRows(supabase, planId),
		supabase
			.from('moving_box_photo')
			.select(PHOTO_COLUMNS)
			.eq('plan_id', planId)
			.not('uploaded_at', 'is', null)
			.order('taken_at')
			.order('id')
	]);
	if (photos.error) logged('Loading photos of moving boxes', photos.error);
	return boxes && photos.data ? { boxes, photos: photos.data } : null;
}

/**
 * Saved (or nothing left to save), failed, no room for it, the number was taken
 * first by the other member's box, `gone` when they have removed the box a text
 * was written for, or not saved because they have written what the box holds in
 * the meantime.
 */
export type BoxOutcome = 'saved' | 'failed' | 'full' | 'taken' | 'gone' | { theirs: OtherContents };

/**
 * Saves one change, which carries only the fields the member changed. Sending
 * the same change again changes nothing, so a new box whose answer was lost
 * keeps its number.
 */
export async function saveBoxChange(
	supabase: Client,
	planId: string,
	change: BoxChange
): Promise<BoxOutcome> {
	const failed = (what: string, error: { code?: string; message: string }) => {
		logged(what, error);
		return 'failed' as const;
	};

	if (change.type === 'remove_box') {
		const { error } = await supabase
			.from('moving_box')
			.delete()
			.eq('id', change.id)
			.eq('plan_id', planId);
		return error ? failed('Removing a moving box', error) : 'saved';
	}

	const { id, was, number, room, contents, fragile, heavy, open_first } = change;
	const fields = { room, contents, fragile, heavy, open_first };
	const { data: current, error: readError } = await supabase
		.from('moving_box')
		.select('contents, updated_by')
		.eq('id', id)
		.eq('plan_id', planId)
		.maybeSingle();
	if (readError) return failed('Reading a moving box', readError);

	if (!current) {
		// Without a number it is a change to a box the other member has removed.
		if (number === undefined) return contents ? 'gone' : 'saved';
		const { error } = await supabase
			.from('moving_box')
			.insert({ id, plan_id: planId, number, ...fields });
		if (error?.message.includes('too_many_boxes')) return 'full';
		if (error?.code === '23505')
			// Otherwise the same box, sent twice at once.
			return error.message.includes('moving_box_number_key') ? 'taken' : 'failed';
		return error ? failed('Adding a moving box', error) : 'saved';
	}

	const theirs = current.contents ?? '';
	if (
		contents !== undefined &&
		was !== undefined &&
		theirs !== was &&
		theirs !== (contents ?? '')
	) {
		return { theirs: { contents: theirs, by: current.updated_by } };
	}
	if (Object.values(fields).every((value) => value === undefined)) return 'saved';
	const { error } = await supabase
		.from('moving_box')
		.update(fields)
		.eq('id', id)
		.eq('plan_id', planId);
	return error ? failed('Saving a moving box', error) : 'saved';
}

/**
 * Saves a photo: its row, its two files, and then that they are there. The page
 * sends a photo again when no answer came, so each step may already be done.
 * `gone` when the box is no longer there: the photo has nowhere to go.
 */
export async function saveBoxPhoto(
	supabase: Client,
	id: string,
	files: { photo: Uint8Array; small: Uint8Array },
	boxId: string,
	takenAt: string | null
): Promise<BoxPhoto | 'full' | 'gone' | 'failed'> {
	const { error: rowError } = await supabase
		.from('moving_box_photo')
		.insert({ id, box_id: boxId, ...(takenAt ? { taken_at: takenAt } : {}) });
	if (rowError?.message.includes('too_many_photos')) return 'full';
	if (rowError?.message.includes('moving_box_gone')) return 'gone';
	if (rowError && rowError.code !== '23505') {
		logged('Adding a photo of a moving box', rowError);
		return 'failed';
	}

	const { data: row, error: readError } = await supabase
		.from('moving_box_photo')
		.select('path, small_path, uploaded_at')
		.eq('id', id)
		.eq('box_id', boxId)
		.maybeSingle();
	if (readError || !row) {
		if (readError) logged('Reading a new photo of a moving box', readError);
		return 'failed';
	}
	if (!row.uploaded_at && !(await uploadPhotoFiles(supabase, row, files))) return 'failed';

	const { data: saved, error: savedError } = await supabase
		.from('moving_box_photo')
		.update({ uploaded_at: row.uploaded_at ?? new Date().toISOString() })
		.eq('id', id)
		.select(PHOTO_COLUMNS)
		.maybeSingle();
	if (savedError || !saved) {
		if (savedError) logged('Saving a photo of a moving box', savedError);
		return 'failed';
	}
	return saved;
}

/** A link to the photo's file that soon stops working, or null when there is none for this member. */
export async function boxPhotoLink(
	supabase: Client,
	id: string,
	size: 'full' | 'small'
): Promise<string | null> {
	const { data: row, error } = await supabase
		.from('moving_box_photo')
		.select('path, small_path')
		.eq('id', id)
		.maybeSingle();
	if (error) logged('Reading a photo of a moving box', error);
	if (!row) return null;
	const { data: link, error: linkError } = await supabase.storage
		.from(PHOTO_BUCKET)
		.createSignedUrl(size === 'small' ? row.small_path : row.path, LINK_SECONDS);
	if (linkError) logged('Linking to a photo of a moving box', linkError);
	return link?.signedUrl ?? null;
}

/** Removes the photo's row, which queues its files; false when that failed. */
export async function removeBoxPhoto(supabase: Client, id: string): Promise<boolean> {
	const { error } = await supabase.from('moving_box_photo').delete().eq('id', id);
	if (error) logged('Removing a photo of a moving box', error);
	return !error;
}
