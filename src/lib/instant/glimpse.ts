import type { ListingStatusName, ListingType } from '#lib/supabase/database.types.ts';

/**
 * What the page with a tapped home on it already knows of the home, to show
 * while the home's own page is on its way (spec 9, Instant pages).
 */
export type Glimpse = {
	id: string;
	title: string | null;
	address: string | null;
	type: ListingType;
	area: string | null;
	image: string | null;
	rent: number | null;
	rooms: number | null;
	/** Null when the list does not say; undefined when it never does. */
	size: number | null | undefined;
};

/** How long the home's page may take before this shows: a quick one comes straight in. */
export const GLIMPSE_AFTER_MS = 120;

type Row = {
	id: string;
	title: string | null;
	address: string | null;
	type: ListingType;
	area?: string | null;
	image?: string | null;
	rent_sek: number | null;
	rooms: number | null;
	size_m2?: number | null;
	status?: ListingStatusName;
};

/** The id of the home whose own page this is, or null for any other page. */
export const homeIdOf = (pathname: string): string | null =>
	/^\/listings\/([0-9a-f]{8}-[0-9a-f-]{27})$/.exec(pathname)?.[1] ?? null;

/** Looks the home up in the open page's data: Hitta's `listings`, På gång's `homes`. */
export function glimpseOf(
	data: { listings?: unknown; homes?: unknown },
	id: string
): Glimpse | null {
	for (const rows of [data.listings, data.homes]) {
		if (!Array.isArray(rows)) continue;
		const row = (rows as Row[]).find((home) => home?.id === id && 'rent_sek' in home);
		if (!row) continue;
		// Applied for, the home's page opens with what comes next, not with its photos.
		const browsing = !row.status || row.status === 'new' || row.status === 'saved';
		return {
			id,
			title: row.title,
			address: row.address,
			type: row.type,
			area: row.area ?? null,
			image: browsing ? (row.image ?? null) : null,
			rent: row.rent_sek,
			rooms: row.rooms,
			size: row.size_m2
		};
	}
	return null;
}
