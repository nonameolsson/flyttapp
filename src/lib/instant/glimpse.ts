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
	/** Null when the home does not say; undefined when the list does not know. */
	rent: number | null | undefined;
	rooms: number | null | undefined;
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

/** Compare's columns know a home's name, and little else. */
type Column = { id: string; name: string; area: string | null; image: string | null };
type Notice = { listing_id: string | null; listing: Omit<Row, 'id'> | null };

const rowsOf = <T>(rows: unknown): T[] => (Array.isArray(rows) ? (rows as T[]) : []);

/**
 * Looks the home up in the open page's data: Hitta's `listings`, På gång's
 * `homes`, the notifications' homes and the `columns` of Compare.
 */
export function glimpseOf(
	data: { listings?: unknown; homes?: unknown; notifications?: unknown; columns?: unknown },
	id: string
): Glimpse | null {
	const notice = rowsOf<Notice>(data.notifications).find((item) => item.listing_id === id);
	const row =
		[...rowsOf<Row>(data.listings), ...rowsOf<Row>(data.homes)].find(
			(home) => home?.id === id && 'rent_sek' in home
		) ?? notice?.listing;
	if (row) {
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
	const column = rowsOf<Column>(data.columns).find((home) => home?.id === id && home.name);
	if (!column) return null;
	return {
		id,
		title: null,
		address: column.name,
		type: 'apartment',
		area: column.area,
		image: column.image,
		rent: undefined,
		rooms: undefined,
		size: undefined
	};
}
