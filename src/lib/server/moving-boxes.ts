import type { SupabaseClient } from '@supabase/supabase-js';
import {
	MAX_DAMAGE,
	type BoxChange,
	type BoxesPart,
	type BoxesState,
	type BoxPhoto,
	type MovingBox,
	type OtherContents
} from '#lib/moving-boxes.ts';
import type {
	DoneChange,
	MovingPiece,
	MovingRoom,
	QuickChange,
	TapeChange,
	TickChange
} from '#lib/moving-day.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { LINK_SECONDS, PHOTO_BUCKET, uploadPhotoFiles } from './viewing-photos.ts';

/**
 * The boxes of a moving plan (issue #354, spec 7.19), always with the member's
 * own client: RLS keeps rows and files to the household, and the database says
 * who changed what and when.
 */

type Client = SupabaseClient<Database>;

const BOX_COLUMNS =
	'id, number, room, contents, fragile, heavy, open_first, updated_by, updated_at, out_at, out_by, in_at, in_by, done_as, done_at, done_by, damage';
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

/** All boxes, or the one with this id. */
export async function loadBoxRows(
	supabase: Client,
	planId: string,
	id?: string
): Promise<MovingBox[] | null> {
	const rows = supabase.from('moving_box').select(BOX_COLUMNS).eq('plan_id', planId);
	const { data, error } = await (id ? rows.eq('id', id) : rows).order('number');
	if (error) logged('Loading moving boxes', error);
	return data;
}

export async function loadRooms(supabase: Client, planId: string): Promise<MovingRoom[] | null> {
	const { data, error } = await supabase
		.from('moving_room')
		.select('id, name, letter, tape')
		.eq('plan_id', planId)
		.order('created_at')
		.order('letter');
	if (error) logged('Loading the rooms of moving boxes', error);
	return data;
}

/** The furniture that comes along, with its ticks. */
export async function loadPieces(supabase: Client, planId: string): Promise<MovingPiece[] | null> {
	const [furniture, ticked] = await Promise.all([
		supabase
			.from('furniture')
			.select('id, name')
			.eq('coming', true)
			.order('created_at')
			.order('name')
			.order('id'),
		supabase
			.from('moving_piece')
			.select('furniture_id, out_at, out_by, in_at, in_by')
			.eq('plan_id', planId)
	]);
	const error = furniture.error ?? ticked.error;
	if (error) logged('Loading ticked furniture', error);
	if (!furniture.data || !ticked.data) return null;
	const rows = new Map(ticked.data.map(({ furniture_id, ...ticks }) => [furniture_id, ticks]));
	const none = { out_at: null, out_by: null, in_at: null, in_by: null };
	return furniture.data.map((piece) => ({ ...none, ...rows.get(piece.id), ...piece }));
}

export async function loadBoxes(supabase: Client, planId: string): Promise<BoxesState | null> {
	const [boxes, rooms, pieces, photos] = await Promise.all([
		loadBoxRows(supabase, planId),
		loadRooms(supabase, planId),
		loadPieces(supabase, planId),
		supabase
			.from('moving_box_photo')
			.select(PHOTO_COLUMNS)
			.eq('plan_id', planId)
			.not('uploaded_at', 'is', null)
			.order('taken_at')
			.order('id')
	]);
	if (photos.error) logged('Loading photos of moving boxes', photos.error);
	return boxes && rooms && pieces && photos.data
		? { boxes, rooms, pieces, photos: photos.data }
		: null;
}

/**
 * What one tick, tape or decision changed, instead of every box: they are many on
 * moving day, and the signal may be weak. The page's next read brings the rest.
 */
export async function loadChanged(
	supabase: Client,
	planId: string,
	change: QuickChange
): Promise<BoxesPart | null> {
	if (change.type === 'tape') {
		const rooms = await loadRooms(supabase, planId);
		return rooms && { rooms };
	}
	if (change.type === 'tick' && change.what === 'piece') {
		const pieces = await loadPieces(supabase, planId);
		return pieces && { pieces };
	}
	const boxes = await loadBoxRows(supabase, planId, change.id);
	return boxes && { boxes };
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

	if (change.type === 'tick') {
		const error = await saveTick(supabase, planId, change);
		if (error) return failed('Ticking something off', error);
		if (change.what === 'box' && change.end === 'in' && change.at)
			await addBoxesTask(supabase, planId);
		return 'saved';
	}
	if (change.type === 'done') {
		const error = await saveDone(supabase, planId, change);
		if (error) return failed('Saving that a box is done', error);
		if (change.as) await addBoxesTask(supabase, planId);
		return 'saved';
	}
	if (change.type === 'tape') {
		const error = await saveTape(supabase, planId, change);
		return error ? failed('Saving the tape of a room', error) : 'saved';
	}

	const { id, was, damage_was, number, room, contents, fragile, heavy, open_first } = change;
	const fields = { room, contents, fragile, heavy, open_first };
	const { data: current, error: readError } = await supabase
		.from('moving_box')
		.select('contents, damage, updated_by')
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
	// Two notes about what broke are both true: neither goes away.
	const noted = current.damage ?? '';
	const both = change.damage && noted && damage_was !== undefined && noted !== damage_was;
	const damage =
		both && !noted.split('\n').includes(change.damage!)
			? `${noted}\n${change.damage}`.slice(0, 2 * MAX_DAMAGE + 1)
			: both
				? undefined
				: change.damage;
	if ([...Object.values(fields), damage].every((value) => value === undefined)) return 'saved';
	const { error } = await supabase
		.from('moving_box')
		.update({ ...fields, damage })
		.eq('id', id)
		.eq('plan_id', planId);
	return error ? failed('Saving a moving box', error) : 'saved';
}

/**
 * One tick, or one taken back. The first tick of a box counts, and the database
 * keeps the two ends in step (`stamp_moving_ticks()`). Taking back spares a
 * tick newer than those the member saw. What is gone has nothing to tick.
 */
/** The change is saved whatever comes of this: the next box asks again. */
async function addBoxesTask(supabase: Client, planId: string) {
	const { error } = await supabase.rpc('add_boxes_task', { p_plan: planId });
	if (error) console.error('Adding the task for the last boxes failed:', error.message);
}

async function saveDone(supabase: Client, planId: string, change: DoneChange) {
	const row = supabase
		.from('moving_box')
		.update(change.as ? { done_as: change.as, done_at: change.at } : { done_as: null })
		.eq('plan_id', planId)
		.eq('id', change.id);
	return (await (change.as || !change.was ? row : row.lte('done_at', change.was))).error;
}

async function saveTick(supabase: Client, planId: string, change: TickChange) {
	const { what, id, end, at, was } = change;
	if (what === 'piece' && at) {
		const { error } = await supabase
			.from('moving_piece')
			.upsert(
				{ plan_id: planId, furniture_id: id },
				{ onConflict: 'plan_id,furniture_id', ignoreDuplicates: true }
			);
		if (error?.message.includes('furniture_gone')) return null;
		if (error) return error;
	}
	const fields = end === 'out' ? { out_at: at } : { in_at: at };
	const row =
		what === 'box'
			? supabase.from('moving_box').update(fields).eq('plan_id', planId).eq('id', id)
			: supabase.from('moving_piece').update(fields).eq('plan_id', planId).eq('furniture_id', id);
	const column = `${end}_at` as const;
	if (at) return (await row.is(column, null)).error;
	if (!was) return (await row).error;
	return (await row.lte(column, was).or(`in_at.is.null,in_at.lte."${was}"`)).error;
}

async function saveTape(supabase: Client, planId: string, { id, tape }: TapeChange) {
	const { error } = await supabase
		.from('moving_room')
		.update({ tape })
		.eq('id', id)
		.eq('plan_id', planId);
	return error;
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

/** What the door signs and the list on paper say; null when the home has no moving plan. */
export async function loadPapers(supabase: Client, listingId: string) {
	const planId = await planOf(supabase, listingId);
	if (planId === undefined) return 'failed';
	if (!planId) return null;
	const [listing, boxes, rooms, pieces] = await Promise.all([
		supabase.from('listing').select('title, address, type').eq('id', listingId).maybeSingle(),
		loadBoxRows(supabase, planId),
		loadRooms(supabase, planId),
		loadPieces(supabase, planId)
	]);
	if (listing.error) logged('Loading a listing for its boxes', listing.error);
	if (!listing.data || !boxes || !rooms || !pieces) return 'failed';
	return { listing: listing.data, boxes, rooms, pieces };
}
