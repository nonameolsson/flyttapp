// What a member has marked on photos of a home's rooms (spec 7.21), kept on this device: which
// room and wall a photo shows, and where the wall's corners are. Pure; the furniture page reads
// and writes the storage.
import { z } from 'zod';
import { SIDES } from '#lib/photo-camera.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 180;
const PREFIX = 'flyttapp:photo-marks:';

const share = z.number().min(0).max(1);
const point = z.object({ x: share, y: share });
const markedSchema = z.object({
	/** The floor plan's address: the room is a place on that drawing. */
	plan: z.string(),
	/** The middle of the room, as rooms are known by their order, which may change. */
	room: point,
	side: z.enum(SIDES),
	/** The corners, then the points along the floor's edges; null where nothing is placed. */
	rings: z.array(point.nullable()).length(6),
	/** The furniture was shown, and not the rings. */
	shown: z.boolean()
});
/** One photo as it was marked. */
export type MarkedPhoto = z.infer<typeof markedSchema>;

const keptSchema = z.object({ at: z.number(), photos: z.record(z.string(), markedSchema) });
/** By the photo's key: its id, or its address in the ad. */
export type MarkedPhotos = Record<string, MarkedPhoto>;

export const photoMarksKey = (listingId: string) => `${PREFIX}${listingId}`;

export const keepPhotoMarks = (photos: MarkedPhotos, now: number) =>
	JSON.stringify({ at: now, photos });

/** What was marked on a home's photos; empty when nothing is kept, or it is too old. */
export function parsePhotoMarks(raw: string | null, now: number): MarkedPhotos {
	if (!raw) return {};
	try {
		const kept = keptSchema.safeParse(JSON.parse(raw));
		return kept.success && now - kept.data.at < KEPT_DAYS * DAY_MS ? kept.data.photos : {};
	} catch {
		return {};
	}
}

/** Removes the marks kept on this device: those too old, or every one when signed out. */
export function dropPhotoMarks(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(PREFIX)) continue;
		const gone = Object.keys(parsePhotoMarks(storage.getItem(key), now)).length === 0;
		if (which === 'all' || gone) storage.removeItem(key);
	}
}
