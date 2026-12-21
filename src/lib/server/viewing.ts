import type { SupabaseClient } from '@supabase/supabase-js';
import { currentStatus } from '#lib/listings/status.ts';
import type { Database } from '#lib/supabase/database.types.ts';
import { CLOSES_AFTER_MS, type ViewingChange, type ViewingRow } from '#lib/viewing.ts';
import { saveNote } from './listing-changes.ts';

/**
 * The checklist of a viewing (issue #193, spec 7.15), always with the
 * member's own client: RLS keeps it to the household, and the database says
 * who changed what and when.
 */

type Client = SupabaseClient<Database>;

/** The household's saved items for a listing, oldest first; null when they could not be read. */
export async function loadViewingRows(
	supabase: Client,
	listingId: string
): Promise<ViewingRow[] | null> {
	const { data, error } = await supabase
		.from('viewing_check')
		.select('kind, item, done, answer, updated_by, updated_at')
		.eq('listing_id', listingId)
		.order('created_at')
		.order('item');
	if (error) console.error('Loading the viewing checklist failed', error.code, error.message);
	return data;
}

/**
 * Saves one change. An item's change carries only the fields the member
 * changed, so one member's tick and the other's answer do not overwrite each
 * other. Sending the same change again after a lost answer changes nothing.
 */
export async function saveViewingChange(
	supabase: Client,
	member: { userId: string },
	listingId: string,
	change: ViewingChange
): Promise<boolean> {
	if (change.type === 'note') {
		const { data: same, error } = await supabase
			.from('listing_note')
			.select('id')
			.eq('listing_id', listingId)
			.eq('author_id', member.userId)
			.eq('body', change.body)
			.limit(1);
		if (error) {
			console.error('Checking for the same note failed', error.code, error.message);
			return false;
		}
		return same.length > 0 || (await saveNote(supabase, listingId, change.body)) !== null;
	}

	if (change.type === 'remove') {
		const { error } = await supabase
			.from('viewing_check')
			.delete()
			.eq('listing_id', listingId)
			.eq('item', change.item);
		if (error) console.error('Removing a viewing item failed', error.code, error.message);
		return !error;
	}

	const { kind, item, done, answer } = change;
	const { error } = await supabase
		.from('viewing_check')
		.upsert({ listing_id: listingId, kind, item, done, answer }, { onConflict: 'listing_id,item' });
	if (error) console.error('Saving a viewing item failed', error.code, error.message);
	return !error;
}

export type UpcomingViewing = {
	id: string;
	viewingAt: string;
	address: string | null;
	title: string | null;
	type: Database['public']['Tables']['listing']['Row']['type'];
	lat: number | null;
	lng: number | null;
};

/** The feed stays open for a while: viewings this far ahead are loaded with it. */
const AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * Booked viewings from three hours ago to a day ahead, soonest first. Apart
 * from the feed's listings, since a landlord often takes the listing down
 * once the viewings are booked.
 */
export async function upcomingViewings(
	supabase: Client,
	now = new Date()
): Promise<UpcomingViewing[]> {
	const from = new Date(now.getTime() - CLOSES_AFTER_MS).toISOString();
	const to = new Date(now.getTime() + AHEAD_MS).toISOString();
	const { data, error } = await supabase
		.from('listing_status')
		.select(
			`viewing_at, listing (id, address, title, type, lat, lng,
			listing_status (status, viewing_at, changed_at), listing_hidden (hidden_at))`
		)
		.eq('status', 'viewing_booked')
		.gte('viewing_at', from)
		.lte('viewing_at', to);
	if (error) {
		// The slip is an extra on the feed: without it the listing page still leads there.
		console.error('Loading upcoming viewings failed', error.code, error.message);
		return [];
	}
	const viewings = new Map<string, UpcomingViewing>();
	for (const { viewing_at, listing } of data) {
		if (!viewing_at || !listing || listing.listing_hidden) continue;
		const { id, address, title, type, lat, lng, listing_status } = listing;
		// An earlier status with another time: the booking has moved or fallen through.
		const current = currentStatus(listing_status);
		if (current?.status !== 'viewing_booked' || current.viewing_at !== viewing_at) continue;
		viewings.set(id, { id, address, title, type, lat, lng, viewingAt: viewing_at });
	}
	return [...viewings.values()].sort((a, b) => Date.parse(a.viewingAt) - Date.parse(b.viewingAt));
}
