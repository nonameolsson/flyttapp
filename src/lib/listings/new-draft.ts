// A listing being added that is not saved yet, kept on this device so a call,
// a closed app or lost reception does not throw it away (spec 5). Pure; the
// page src/routes/(app)/listings/new/ reads and writes the storage.
import { z } from 'zod';
import { isUnset } from './paste.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 7;
const DRAFT_PREFIX = 'flyttapp:new-listing:';

const text = z.record(z.string(), z.string());

/**
 * What the page holds before a save. The text can hold a landlord's name and
 * phone number, so it never leaves the device, is dropped after a week and is
 * cleared at sign-out. The photo is not in it: the app says it is not kept.
 */
const draftSchema = z.object({
	at: z.number(),
	/** The form's one-time token: a save whose answer never came is then not added twice. */
	token: z.string(),
	fields: text,
	/** The fields the member filled in, which a new reading must not replace. */
	typed: z.array(z.string()),
	/** The fields the member emptied, which a new reading must leave empty. */
	cleared: z.array(z.string()).default([]),
	/** The text box, as it stands. */
	box: z.string(),
	reading: z
		.object({
			values: text,
			pasted: z.string(),
			by: z.enum(['ai', 'rules', 'failed', 'photo']).nullable(),
			linkOnly: z.boolean(),
			contractAssumed: z.boolean()
		})
		.nullable(),
	photographed: z.boolean(),
	position: z
		.object({ lat: z.number(), lng: z.number(), accuracy: z.number().nullable() })
		.nullable()
});

export type ListingDraft = z.infer<typeof draftSchema>;

/** Per member: two members may share a device. */
export function draftKey(userId: string): string {
	return `${DRAFT_PREFIX}${userId}`;
}

// Always in the form, whether or not anyone has written anything.
const NOT_CONTENT: Record<string, string | null> = {
	token: null,
	confirm_duplicate: null,
	contract_type: 'unknown'
};

/** Whether there is anything in it worth keeping. */
export function draftHasContent(draft: ListingDraft): boolean {
	return (
		draft.box.trim() !== '' ||
		draft.position !== null ||
		Object.entries(draft.fields).some(
			([name, value]) =>
				value.trim() !== '' && NOT_CONTENT[name] !== null && NOT_CONTENT[name] !== value
		)
	);
}

/**
 * The fields the member filled in after a reading put `after` in the form. One
 * they emptied is not among them: without the reading there is nothing to empty.
 */
export function editedSince(
	after: Record<string, string>,
	now: Pick<ListingDraft, 'fields' | 'typed'>
): string[] {
	return now.typed.filter(
		(name) => now.fields[name] !== after[name] && !isUnset(name, now.fields[name])
	);
}

/** The page as it was `before` a reading, with what the member wrote after it kept. */
export function withoutReading(
	before: ListingDraft,
	after: Record<string, string>,
	now: ListingDraft
): ListingDraft {
	const edited = editedSince(after, now);
	return {
		...before,
		fields: {
			...before.fields,
			...Object.fromEntries(edited.map((name) => [name, now.fields[name]]))
		},
		typed: [...new Set([...before.typed, ...edited])],
		cleared: before.cleared.filter((name) => !edited.includes(name))
	};
}

/** The kept draft, or null when there is none, it is too old or it does not fit any more. */
export function parseDraft(raw: string | null, now: number): ListingDraft | null {
	if (!raw) return null;
	try {
		const draft = draftSchema.safeParse(JSON.parse(raw));
		return draft.success && now - draft.data.at < KEPT_DAYS * DAY_MS ? draft.data : null;
	} catch {
		return null;
	}
}

/** Removes drafts kept on this device: those past their week, or every one when signed out. */
export function dropDrafts(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(DRAFT_PREFIX)) continue;
		if (which === 'all' || !parseDraft(storage.getItem(key), now)) storage.removeItem(key);
	}
}
