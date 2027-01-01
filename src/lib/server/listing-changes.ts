import type { SupabaseClient } from '@supabase/supabase-js';
import type { StatusInput } from '#lib/listings/status.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * Saving a listing's status and notes (spec 7.3), shared by the listing page,
 * the feed and the chat's approved actions (7.17). Always with the member's
 * own client: RLS keeps it to the household, and the database stamps who did
 * it and when. A failure is logged here.
 */

type Client = SupabaseClient<Database>;

/** Adds a change to the listing's status history (the latest one is its status); answers the change's id, or null when it was not saved. */
export async function saveStatus(
	supabase: Client,
	listingId: string,
	change: StatusInput
): Promise<string | null> {
	const { data, error } = await supabase
		.from('listing_status')
		.insert({ listing_id: listingId, ...change })
		.select('id')
		.single();
	if (error) console.error('Saving status failed', error.code, error.message);
	return data?.id ?? null;
}

/** The household keeps waiting for the landlord's answer: the question comes back later (spec 7.7). */
export async function keepWaiting(
	supabase: Client,
	listingId: string,
	form: FormData
): Promise<boolean> {
	// An undo says what was there before: a time, or nothing.
	const before = form.get('before');
	const { error } = await supabase.rpc('keep_waiting', {
		p_listing: listingId,
		...(typeof before === 'string' && { p_at: before || null })
	});
	if (error) console.error('Saving that they keep waiting failed', error.code, error.message);
	return !error;
}

/**
 * Adds a note to the listing, written by the member; answers its id, or null
 * when it was not saved. `writtenByApp`: the app made the text (a sent message,
 * a landlord's reply), so the other member is not told of it (spec 7.4).
 */
export async function saveNote(
	supabase: Client,
	listingId: string,
	body: string,
	{
		writtenByApp = false,
		writtenDuring
	}: { writtenByApp?: boolean; writtenDuring?: 'viewing' | 'impression' } = {}
): Promise<string | null> {
	const { data, error } = await supabase
		.from('listing_note')
		.insert({
			listing_id: listingId,
			body,
			...(writtenByApp && { written_by_app: true }),
			...(writtenDuring && { written_during: writtenDuring })
		})
		.select('id')
		.single();
	if (error) console.error('Saving note failed', error.code, error.message);
	return data?.id ?? null;
}
