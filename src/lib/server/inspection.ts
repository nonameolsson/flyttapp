import type { SupabaseClient } from '@supabase/supabase-js';
import {
	startingRooms,
	type InspectionChange,
	type InspectionPhoto,
	type InspectionState,
	type OtherNote
} from '#lib/inspection.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { LINK_SECONDS, PHOTO_BUCKET, uploadPhotoFiles } from './viewing-photos.ts';

/**
 * The move-in inspection (issue #224, spec 7.19), always with the member's own
 * client: RLS keeps rows and files to the household, and the database says who
 * changed what and when.
 */

type Client = SupabaseClient<Database>;

const PHOTO_COLUMNS = 'id, room_id, fault_id, taken_at, uploaded_by';

function logged(what: string, error: { code?: string; message: string }) {
	console.error(`${what} failed`, error.code, error.message);
}

/** The listing's inspection; null when none has been started. */
export async function loadInspection(
	supabase: Client,
	listingId: string
): Promise<InspectionState | null | 'failed'> {
	const [details, rooms, faults, photos] = await Promise.all([
		supabase
			.from('move_in_inspection')
			.select('inspected_on, electricity, water, heating, keys, tags')
			.eq('listing_id', listingId)
			.maybeSingle(),
		supabase
			.from('inspection_room')
			.select('id, kind, number, name, position, condition, note, updated_by, updated_at')
			.eq('listing_id', listingId)
			.order('position')
			.order('created_at'),
		supabase
			.from('inspection_fault')
			.select('id, room_id, body, found_on, created_by, created_at')
			.eq('listing_id', listingId)
			.order('found_on')
			.order('created_at'),
		supabase
			.from('inspection_photo')
			.select(PHOTO_COLUMNS)
			.eq('listing_id', listingId)
			.not('uploaded_at', 'is', null)
			.order('taken_at')
			.order('id')
	]);
	const error = details.error ?? rooms.error ?? faults.error ?? photos.error;
	if (error) logged('Loading a move-in inspection', error);
	if (error || !rooms.data || !faults.data || !photos.data) return 'failed';
	if (!details.data) return null;
	return { details: details.data, rooms: rooms.data, faults: faults.data, photos: photos.data };
}

/** Starts the inspection with the rooms the home's size suggests; false when that failed. */
export async function startInspection(
	supabase: Client,
	listingId: string,
	day: string,
	roomCount: number | null,
	newId: () => string = () => crypto.randomUUID()
): Promise<boolean> {
	const { error } = await supabase.rpc('start_move_in_inspection', {
		p_listing: listingId,
		p_on: day,
		p_rooms: startingRooms(roomCount, newId)
	});
	if (error) logged('Starting a move-in inspection', error);
	return !error;
}

/**
 * Saved (or nothing left to save), failed, no room for it, or not saved because
 * the other member has written on the room in the meantime.
 */
export type InspectionOutcome = 'saved' | 'failed' | 'full' | { theirs: OtherNote };

const FULL = /too_many_(rooms|faults)/;

/** The columns of a change, without what says which change it is. */
function withoutType<T extends { type: string }>(change: T): Omit<T, 'type'> {
	const fields: Partial<T> = { ...change };
	delete fields.type;
	return fields as Omit<T, 'type'>;
}

/**
 * Saves one change. A room's change carries only the fields the member changed,
 * and a note written over one the member has not seen is not saved: the page
 * asks what to do with both. Sending the same change again changes nothing.
 */
export async function saveInspectionChange(
	supabase: Client,
	listingId: string,
	change: InspectionChange
): Promise<InspectionOutcome> {
	const done = (what: string, error: { code?: string; message: string } | null) => {
		if (!error) return 'saved';
		logged(what, error);
		return 'failed';
	};

	if (change.type === 'details') {
		const fields = withoutType(change);
		if (Object.keys(fields).length === 0) return 'saved';
		const { error } = await supabase
			.from('move_in_inspection')
			.update(fields)
			.eq('listing_id', listingId);
		return done('Saving inspection details', error);
	}

	if (change.type === 'remove_room' || change.type === 'remove_fault') {
		const table = change.type === 'remove_room' ? 'inspection_room' : 'inspection_fault';
		const { error } = await supabase
			.from(table)
			.delete()
			.eq('id', change.id)
			.eq('listing_id', listingId);
		return done('Removing from an inspection', error);
	}

	if (change.type === 'fault') {
		const fault = {
			id: change.id,
			listing_id: listingId,
			room_id: change.room_id,
			body: change.body,
			found_on: change.found_on
		};
		let { error } = await supabase.from('inspection_fault').insert(fault);
		// The other member removed the room: the fault is kept, without one.
		if (error?.code === '23503' && change.room_id) {
			({ error } = await supabase.from('inspection_fault').insert({ ...fault, room_id: null }));
		}
		if (error?.message.includes('too_many_faults')) return 'full';
		return done('Adding a fault', error?.code === '23505' ? null : error);
	}

	const { id, was, kind, position, ...fields } = withoutType(change);
	const { data: current, error: readError } = await supabase
		.from('inspection_room')
		.select('note, updated_by')
		.eq('id', id)
		.eq('listing_id', listingId)
		.maybeSingle();
	if (readError) return done('Reading a room', readError);

	if (!current) {
		// Without a kind it is a change to a room the other member has removed.
		if (!kind) return 'saved';
		const { error } = await supabase
			.from('inspection_room')
			.insert({ id, listing_id: listingId, kind, position, ...fields });
		if (error && FULL.test(error.message)) return 'full';
		return done('Adding a room', error?.code === '23505' ? null : error);
	}

	const theirs = current.note ?? '';
	if (
		fields.note !== undefined &&
		was !== undefined &&
		theirs !== was &&
		theirs !== (fields.note ?? '')
	) {
		return { theirs: { note: theirs, by: current.updated_by } };
	}
	if (Object.keys(fields).length === 0) return 'saved';
	const { error } = await supabase
		.from('inspection_room')
		.update(fields)
		.eq('id', id)
		.eq('listing_id', listingId);
	return done('Saving a room', error);
}

/**
 * Saves a photo: its row, its two files, and then that they are there. The page
 * sends a photo again when no answer came, so each step may already be done.
 */
export async function saveInspectionPhoto(
	supabase: Client,
	listingId: string,
	id: string,
	files: { photo: Uint8Array; small: Uint8Array },
	shows: { room_id: string | null; fault_id: string | null },
	takenAt: string | null
): Promise<InspectionPhoto | 'full' | 'failed'> {
	const { error: rowError } = await supabase.from('inspection_photo').insert({
		id,
		listing_id: listingId,
		...shows,
		...(takenAt ? { taken_at: takenAt } : {})
	});
	if (rowError?.message.includes('too_many_photos')) return 'full';
	if (rowError && rowError.code !== '23505') {
		logged('Adding an inspection photo', rowError);
		return 'failed';
	}

	const { data: row, error: readError } = await supabase
		.from('inspection_photo')
		.select('path, small_path, uploaded_at')
		.eq('id', id)
		.eq('listing_id', listingId)
		.maybeSingle();
	if (readError || !row) {
		if (readError) logged('Reading a new inspection photo', readError);
		return 'failed';
	}
	if (!row.uploaded_at && !(await uploadPhotoFiles(supabase, row, files))) return 'failed';

	const { data: saved, error: savedError } = await supabase
		.from('inspection_photo')
		.update({ uploaded_at: row.uploaded_at ?? new Date().toISOString() })
		.eq('id', id)
		.select(PHOTO_COLUMNS)
		.maybeSingle();
	if (savedError || !saved) {
		if (savedError) logged('Saving an inspection photo', savedError);
		return 'failed';
	}
	return saved;
}

/** A link to the photo's file that soon stops working, or null when there is none for this member. */
export async function inspectionPhotoLink(
	supabase: Client,
	listingId: string,
	id: string,
	size: 'full' | 'small'
): Promise<string | null> {
	const { data: row, error } = await supabase
		.from('inspection_photo')
		.select('path, small_path')
		.eq('id', id)
		.eq('listing_id', listingId)
		.maybeSingle();
	if (error) logged('Reading an inspection photo', error);
	if (!row) return null;
	const { data: link, error: linkError } = await supabase.storage
		.from(PHOTO_BUCKET)
		.createSignedUrl(size === 'small' ? row.small_path : row.path, LINK_SECONDS);
	if (linkError) logged('Linking to an inspection photo', linkError);
	return link?.signedUrl ?? null;
}

/** Removes the photo's row, which queues its files; false when that failed. */
export async function removeInspectionPhoto(
	supabase: Client,
	listingId: string,
	id: string
): Promise<boolean> {
	const { error } = await supabase
		.from('inspection_photo')
		.delete()
		.eq('id', id)
		.eq('listing_id', listingId);
	if (error) logged('Removing an inspection photo', error);
	return !error;
}

/**
 * How much photo a report carries at full size. Past this the file gets hard to
 * email (25 MB is a common limit, and attaching adds a third), so the small
 * files are used instead.
 */
export const REPORT_PHOTO_BYTES = 15 * 1024 * 1024;
/** Photos fetched at once. */
const AT_ONCE = 6;

/**
 * The files of a report's photos, by photo id: all full size, or all small when
 * the full ones are over the budget. Null when one could not be fetched: a
 * report with a photo missing would look complete.
 */
export async function loadReportPhotos(
	supabase: Client,
	listingId: string,
	ids: readonly string[],
	budget = REPORT_PHOTO_BYTES
): Promise<{ files: Map<string, Uint8Array>; small: boolean } | null> {
	if (ids.length === 0) return { files: new Map(), small: false };
	const { data: rows, error } = await supabase
		.from('inspection_photo')
		.select('id, path, small_path')
		.eq('listing_id', listingId);
	if (error) logged('Reading the photos of an inspection report', error);
	if (!rows) return null;
	const paths = new Map(rows.map((row) => [row.id, row]));

	for (const small of [false, true]) {
		const files = new Map<string, Uint8Array>();
		let total = 0;
		for (let start = 0; start < ids.length && (small || total <= budget); start += AT_ONCE) {
			const fetched = await Promise.all(
				ids.slice(start, start + AT_ONCE).map(async (id) => {
					const row = paths.get(id);
					if (!row) return false;
					const { data, error: fileError } = await supabase.storage
						.from(PHOTO_BUCKET)
						.download(small ? row.small_path : row.path);
					if (fileError) logged('Fetching a photo for an inspection report', fileError);
					if (!data) return false;
					const bytes = new Uint8Array(await data.arrayBuffer());
					files.set(id, bytes);
					total += bytes.length;
					return true;
				})
			);
			if (fetched.includes(false)) return null;
		}
		if (small || total <= budget) return { files, small };
	}
	return null;
}
