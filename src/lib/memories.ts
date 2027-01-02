import type { Notice } from '#lib/alerts.ts';
import { addDays } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Database, Language, PendingPhotoNotice } from '#lib/supabase/database.types.ts';

// Photos of a move (issue #436, spec 7.19): friends send theirs through the helpers' link, and
// the members choose which to keep beside their own. Pure; the limits are the database's
// (private.check_move_photo(), reserve_move_photo()).

export const MAX_FRIEND_PHOTOS = 30;
export const MAX_OWN_PHOTOS = 50;
/** As private.takes_photos() and prune_move_photos() count, from the last day of the move. */
export const SEND_DAYS = 14;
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

/** What the browser's queue says of the photos that are not on the server yet. */
type Underway = { failed: boolean; answered: boolean; busy: boolean; full: boolean };

/**
 * Why photos have not arrived, and how many of them have; empty when all is well.
 * `sent` counts those that are there, so that nobody sends them again.
 */
export function notArrived(
	{ sent, waiting, state }: { sent: number; waiting: number; state: Underway },
	options?: { locale: Language }
): string {
	if (waiting === 0 || !(state.full || state.failed)) return '';
	const counts = { sent, total: sent + waiting };
	if (state.full)
		return sent > 0
			? m.friend_photos_full_rest(counts, options)
			: m.friend_photos_full({}, options);
	if (state.busy)
		return sent > 0
			? m.friend_photos_busy_rest(counts, options)
			: m.friend_photos_busy({}, options);
	if (state.answered)
		return sent > 0
			? m.friend_photos_again_rest(counts, options)
			: waiting === 1
				? m.friend_photos_again_one({}, options)
				: m.friend_photos_again({}, options);
	return sent > 0
		? m.friend_photos_waiting_rest(counts, options)
		: waiting === 1
			? m.friend_photos_waiting_one({}, options)
			: m.friend_photos_waiting({}, options);
}

/** What of a pick did not come along: too many, or not a photo that can be read. */
export function leftOut(
	{ over, max, unreadable }: { over: number; max: number; unreadable: number },
	options?: { locale: Language }
): string {
	return [
		over === 1 && m.friend_photos_left_out_one({ max }, options),
		over > 1 && m.friend_photos_left_out({ max, count: over }, options),
		unreadable === 1 && m.friend_photos_unreadable_one({}, options),
		unreadable > 1 && m.friend_photos_unreadable({ count: unreadable }, options)
	]
		.filter(Boolean)
		.join(' ');
}

/** From when the row on Flytten says that what is not saved goes away, and when it is red. */
const SAY_DAYS = 10;
const LATE_DAYS = 3;
export function goesSoon(
	{ fresh }: PhotoCounts,
	last: string,
	today: string
): { on: string; late: boolean } | null {
	const on = keptUntilDay(last);
	if (fresh === 0 || today < addDays(on, -SAY_DAYS)) return null;
	return { on, late: today >= addDays(on, -LATE_DAYS) };
}

/** How many wait and how many are kept. */
export const photoCounts = (photos: readonly Pick<MovePhoto, 'saved_at'>[]) => {
	const saved = photos.filter(({ saved_at }) => saved_at !== null).length;
	return { saved, fresh: photos.length - saved };
};
export type PhotoCounts = ReturnType<typeof photoCounts>;

/** From when the row says that the link to the shared page ends. */
const LINK_DAYS = 5;
/** What the row says of the page to share: make one, or that its link ends soon. */
export function recapAsks(
	{ fresh, saved }: PhotoCounts,
	until: string | null,
	today: string
): { what: 'make' } | { what: 'ends'; on: string } | null {
	// What waits to be looked at comes first.
	if (until === null) return fresh === 0 && saved > 0 ? { what: 'make' } : null;
	return today <= until && today >= addDays(until, -LINK_DAYS) ? { what: 'ends', on: until } : null;
}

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
