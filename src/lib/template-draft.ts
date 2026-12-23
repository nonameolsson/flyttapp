// A message template being written that is not added yet (spec 7.6), kept on
// this device so leaving the page does not throw it away. Pure; Templates.svelte
// on the Ansökan page reads and writes the storage.
import { z } from 'zod';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 30;
const PREFIX = 'flyttapp:new-template:';

const fieldsSchema = z.object({ name: z.string(), body_sv: z.string(), body_en: z.string() });
const keptSchema = fieldsSchema.extend({ at: z.number() });

export type TemplateFields = z.infer<typeof fieldsSchema>;

/** Per member: two members may share a device. */
export function templateDraftKey(userId: string): string {
	return `${PREFIX}${userId}`;
}

/** What to store, or null when it says no more than the form it started from. */
export function templateDraft(
	fields: TemplateFields,
	start: TemplateFields,
	now: number
): string | null {
	const names = ['name', 'body_sv', 'body_en'] as const;
	// A browser may hand the text back with other line breaks than it was given.
	const plain = (text: string) => text.replace(/\r\n?/g, '\n');
	const empty = names.every((name) => fields[name].trim() === '');
	const same = names.every((name) => plain(fields[name]) === plain(start[name]));
	return empty || same ? null : JSON.stringify({ ...fields, at: now });
}

/** The kept template, or null when there is none, it is too old or it does not fit any more. */
export function parseTemplateDraft(raw: string | null, now: number): TemplateFields | null {
	if (!raw) return null;
	try {
		const kept = keptSchema.safeParse(JSON.parse(raw));
		if (!kept.success || now - kept.data.at >= KEPT_DAYS * DAY_MS) return null;
		const { name, body_sv, body_en } = kept.data;
		return { name, body_sv, body_en };
	} catch {
		return null;
	}
}

/** Removes templates kept on this device: those too old, or every one when signed out. */
export function dropTemplateDrafts(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(PREFIX)) continue;
		if (which === 'all' || !parseTemplateDraft(storage.getItem(key), now)) storage.removeItem(key);
	}
}
