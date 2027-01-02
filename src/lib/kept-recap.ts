// What a member has changed on the recap of a move and not saved (issue #436, spec 7.19), kept
// on this device. Pure; the page that makes the recap reads and writes the storage.
import { z } from 'zod';

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const PREFIX = 'flyttapp:recap:';

const draftSchema = z.object({
	photos: z.array(z.string()),
	cover: z.string().nullable(),
	greeting: z.string(),
	language: z.enum(['sv', 'en']),
	numbers: z.boolean()
});
export type RecapDraft = z.infer<typeof draftSchema>;
const keptSchema = z.object({ at: z.number(), draft: draftSchema });

/** Per member and home: two members may share a device. */
export const recapDraftKey = (userId: string, listingId: string) =>
	`${PREFIX}${userId}:${listingId}`;

/** Whether two say the same, whatever order the photos were picked in. */
export const sameRecap = (a: RecapDraft, b: RecapDraft) =>
	a.cover === b.cover &&
	a.greeting.trim() === b.greeting.trim() &&
	a.language === b.language &&
	a.numbers === b.numbers &&
	[...a.photos].sort().join() === [...b.photos].sort().join();

export const keepRecapDraft = (draft: RecapDraft, now: number) =>
	JSON.stringify({ at: now, draft });

export function parseRecapDraft(raw: string | null, now: number): RecapDraft | null {
	if (!raw) return null;
	try {
		const kept = keptSchema.safeParse(JSON.parse(raw));
		return kept.success && now - kept.data.at < KEPT_MS ? kept.data.draft : null;
	} catch {
		return null;
	}
}

/** Removes what is kept on this device: what is too old, or everything at sign-out. */
export function dropRecapDrafts(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(PREFIX)) continue;
		if (which === 'all' || !parseRecapDraft(storage.getItem(key), now)) storage.removeItem(key);
	}
}
