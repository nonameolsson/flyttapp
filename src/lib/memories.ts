import type { Notice } from '#lib/alerts.ts';
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Database, PendingPhotoNotice } from '#lib/supabase/database.types.ts';

// Photos of a move (issue #436, spec 7.19): friends send theirs through the helpers' link, and
// the members choose which to keep beside their own. Pure; the limits are the database's
// (private.check_move_photo(), reserve_move_photo()).

export const MAX_FRIEND_PHOTOS = 30;
export const MAX_OWN_PHOTOS = 50;
/** As private.takes_photos() and prune_move_photos() count, from the last day of the move. */
const SEND_DAYS = 14;
const KEEP_DAYS = 30;

/** A photo as the page reads it; its files have their own addresses. */
export type MovePhoto = Pick<
	Database['public']['Tables']['move_photo']['Row'],
	'id' | 'link_id' | 'from_friend' | 'uploaded_by' | 'taken_at' | 'saved_at' | 'created_at'
>;

const inOrder = (a: MovePhoto, b: MovePhoto) =>
	// Without a time it can't be put among the others.
	(a.taken_at ?? '9').localeCompare(b.taken_at ?? '9') || a.created_at.localeCompare(b.created_at);

/** What is kept, as the day went. */
export const savedPhotos = <T extends MovePhoto>(photos: readonly T[]): T[] =>
	photos.filter(({ saved_at }) => saved_at !== null).sort(inOrder);

export type PhotoGroup<T> = { link: string | null; photos: T[] };
/** What friends have sent and nobody has saved, by link: a link gone astray is removed at once. */
export function newPhotos<T extends MovePhoto>(photos: readonly T[]): PhotoGroup<T>[] {
	const groups = new Map<string | null, T[]>();
	for (const photo of photos.filter(({ saved_at }) => saved_at === null).sort(inOrder))
		groups.set(photo.link_id, [...(groups.get(photo.link_id) ?? []), photo]);
	return [...groups].map(([link, group]) => ({ link, photos: group }));
}

/**
 * Whether friends can send photos: not yet (`from`), now (`until`), not any more, or not
 * without a link that works or with the setting off.
 */
export type Sending =
	| { state: 'off' | 'none' | 'over' }
	| { state: 'ahead'; from: string }
	| { state: 'now'; until: string };

export function sending({
	on,
	first,
	last,
	links,
	today
}: {
	on: boolean;
	first: string;
	last: string;
	/** The last day of each link that works. */
	links: readonly string[];
	today: string;
}): Sending {
	const end = addDays(last, SEND_DAYS);
	if (today > end) return { state: 'over' };
	if (!on) return { state: 'off' };
	const until = [...links].sort().at(-1);
	if (!until || until < today) return { state: 'none' };
	if (today < first) return { state: 'ahead', from: first };
	return { state: 'now', until: until < end ? until : end };
}

/** The last day friends' photos are there unless they are saved. */
export const keptUntilDay = (last: string) => addDays(last, KEEP_DAYS);

/** How many wait and how many are kept. */
export const photoCounts = (photos: readonly Pick<MovePhoto, 'saved_at'>[]) => {
	const saved = photos.filter(({ saved_at }) => saved_at !== null).length;
	return { saved, fresh: photos.length - saved };
};
export type PhotoCounts = ReturnType<typeof photoCounts>;

/** The same in words, for a row: what waits comes first. */
export function photosSay({ fresh, saved }: PhotoCounts): string {
	if (fresh + saved === 0) return m.memories_row_none();
	return [
		fresh > 0 && (fresh === 1 ? m.memories_row_new_one() : m.memories_row_new({ count: fresh })),
		saved > 0 && (saved === 1 ? m.memories_row_saved_one() : m.memories_row_saved({ count: saved }))
	]
		.filter(Boolean)
		.join(' · ');
}

/**
 * On Flytten the photos take the helpers' row from the day after the move: when there are
 * some, or when nothing else is left to say about who helped.
 */
export const photosTakeRow = (
	{ fresh, saved }: PhotoCounts,
	last: string,
	today: string,
	helpers: boolean
) => today > last && (fresh + saved > 0 || (!helpers && today <= addDays(last, KEEP_DAYS)));

/** The evening after the move, once, to both members. */
export function photosNotice({
	language,
	listing_id,
	count
}: Pick<PendingPhotoNotice, 'language' | 'listing_id' | 'count'>): Notice {
	const options = { locale: language };
	return {
		title:
			count === 1
				? m.memories_notice_title_one({}, options)
				: m.memories_notice_title({ count }, options),
		body: m.memories_notice_body({}, options),
		url: `/listings/${listing_id}/move/memories`,
		tag: `move-photos-${listing_id}`,
		kind: 'helper_answer',
		listingId: null
	};
}
