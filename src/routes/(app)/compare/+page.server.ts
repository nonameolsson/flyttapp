import { error, redirect } from '@sveltejs/kit';
import { detectDeposit, detectIncluded } from '#lib/costs.ts';
import { currentStatus } from '#lib/listings/status.ts';
import { parseCompareIds } from '#lib/listings/compare.ts';
import { conditionFor } from '#lib/server/listing-condition.ts';
import { loadMoney } from '#lib/server/money.ts';
import { loadCommute } from '#lib/server/places.ts';
import { splitRatings } from '#lib/ratings.ts';
import type { PageServerLoad } from './$types';

/** Both overall ratings once both are revealed, else how many have rated (spec 7.15). */
function compareRating({ mine, other }: ReturnType<typeof splitRatings>) {
	const rated = (mine ? 1 : 0) + (other ? 1 : 0);
	if (mine && other?.revealed && mine.overall !== null && other.overall !== null) {
		return { rated, mine: mine.overall, other: other.overall };
	}
	return { rated, mine: null, other: null };
}

/** Two or three listings side by side (spec 7.3), picked in the feed's saved view. */
export const load: PageServerLoad = async ({ locals, url }) => {
	const ids = parseCompareIds(url.searchParams.get('ids'));
	// Nothing to compare: back to the saved view, where listings are picked.
	if (ids.length < 2) redirect(303, '/?view=saved');

	const [listingsResult, preferencesResult, membersResult, money, ratingsResult] =
		await Promise.all([
			// RLS keeps this to the household's own listings.
			locals.supabase
				.from('listing')
				.select(
					`id, title, description, address, area, lat, lng, type, rooms, size_m2, rent_sek,
				utilities_sek, balcony, garden, build_year, renovation_year, available_from,
				available_to, closes_at, contract_type, furnished, first_seen_at, removed_at,
				listing_source (posted_at), listing_image (url, position),
				listing_status (status, viewing_at, changed_at),
				listing_note (author_id, body, created_at),
				listing_condition (text_hash, level)`
				)
				.in('id', ids),
			locals.supabase.from('user_preferences').select('*').eq('user_id', locals.user!.id).single(),
			locals.supabase.from('profile').select('id, display_name, email'),
			loadMoney(locals.supabase),
			// Ratings after a viewing (spec 7.15); the other member's values only
			// once this member has rated.
			locals.supabase.rpc('listing_ratings', { p_listings: ids })
		]);
	if (ratingsResult.error) console.error('Loading ratings failed', ratingsResult.error.message);

	if (listingsResult.error) {
		console.error('Loading listings to compare failed', listingsResult.error);
		error(500, 'Listings could not be loaded');
	}
	if (!preferencesResult.data) error(500, 'Preferences missing');

	// Travel times for the commute factor (spec 6, 7.8).
	const commute = await loadCommute(locals.supabase, preferencesResult.data, ids);

	const names = new Map((membersResult.data ?? []).map((p) => [p.id, p.display_name || p.email]));
	const byId = new Map(listingsResult.data.map((row) => [row.id, row]));
	const listings = ids.flatMap((id) => {
		const row = byId.get(id);
		if (!row) return [];
		const {
			description,
			listing_source,
			listing_image,
			listing_status,
			listing_note,
			listing_condition,
			...listing
		} = row;
		const text = `${listing.title ?? ''}\n${description ?? ''}`;
		const status = currentStatus(listing_status);
		return [
			{
				...listing,
				sources: listing_source,
				commute: commute[listing.id] ?? null,
				condition: conditionFor(listing_condition, listing.title, description),
				included: detectIncluded(text),
				deposit: detectDeposit(text),
				image: [...listing_image].sort((a, b) => a.position - b.position)[0]?.url ?? null,
				status: status?.status ?? 'new',
				viewingAt: status?.viewing_at ?? null,
				rating: compareRating(
					splitRatings((ratingsResult.data ?? []).filter((r) => r.listing_id === listing.id))
				),
				// Newest first; the page shows the latest two.
				notes: [...listing_note]
					.sort((a, b) => b.created_at.localeCompare(a.created_at))
					.map((note) => ({
						body: note.body,
						author: (note.author_id && names.get(note.author_id)) || null
					}))
			}
		];
	});

	return {
		listings,
		preferences: preferencesResult.data,
		costs: money.costs,
		rentLimit: money.rentLimit
	};
};
