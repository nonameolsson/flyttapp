import { m } from '#lib/paraglide/messages.js';
import type { ListingType } from '#lib/supabase/database.types.ts';
import { formatNumber, formatRent, listingName } from './labels.ts';

/** Sharing a home from its page (spec 7.3): the text, and the ad to link to. */

/**
 * The home in one line, "Exempelgatan 12, 3 rum, 74 m², 8 900 kr/mån". Only
 * what the ad itself says: never the score, the status, notes or finances.
 */
export function shareText(listing: {
	address: string | null;
	title: string | null;
	area: string | null;
	type: ListingType;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
}): string {
	return [
		listingName(listing),
		// Without an address, the area is all that says where the home is.
		listing.address ? null : listing.area,
		listing.rooms === null ? null : m.listing_rooms({ rooms: formatNumber(listing.rooms) }),
		listing.size_m2 === null ? null : m.listing_size({ size: formatNumber(listing.size_m2) }),
		listing.rent_sek === null ? null : formatRent(listing.rent_sek)
	]
		.filter(Boolean)
		.join(', ');
}

export type SharedAd = { source: string; url: string };

/**
 * The ad to send to someone without a login: one still up, and rather not
 * Facebook, where a post often shows only to members of its group. A removed
 * home has none: an admin's removal marks the listing, not its sources.
 */
export function shareableAd(listing: {
	removed_at: string | null;
	sources: readonly { source: string; url: string | null; removed_at: string | null }[];
}): SharedAd | null {
	if (listing.removed_at) return null;
	const open = listing.sources.flatMap(({ source, url, removed_at }) =>
		url && !removed_at && /^https?:\/\//i.test(url) ? [{ source, url }] : []
	);
	return open.find((ad) => ad.source !== 'facebook') ?? open[0] ?? null;
}
