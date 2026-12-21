import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, ListingStatusName } from '#lib/supabase/database.types.ts';

/**
 * Saving a listing's status and notes (spec 7.3), shared by the listing page,
 * the feed and the chat's approved actions (7.17). Always with the member's
 * own client: RLS keeps it to the household, and the database stamps who did
 * it and when. Each answers whether it was saved; a failure is logged here.
 */

type Client = SupabaseClient<Database>;

/** Adds a change to the listing's status history; the latest one is its status. */
export async function saveStatus(
	supabase: Client,
	listingId: string,
	change: { status: ListingStatusName; viewing_at: string | null }
): Promise<boolean> {
	const { error } = await supabase
		.from('listing_status')
		.insert({ listing_id: listingId, ...change });
	if (error) console.error('Saving status failed', error.code, error.message);
	return !error;
}

/** Adds a note to the listing, written by the member. */
export async function saveNote(
	supabase: Client,
	listingId: string,
	body: string
): Promise<boolean> {
	const { error } = await supabase.from('listing_note').insert({ listing_id: listingId, body });
	if (error) console.error('Saving note failed', error.code, error.message);
	return !error;
}
