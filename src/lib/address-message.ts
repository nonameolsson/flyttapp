// The message with the new address (issue #395, spec 7.19), as the member has
// changed it: kept on this device. The address itself is saved with the move. Pure;
// AddressMessage.svelte reads and writes the storage.
import { z } from 'zod';
import type { Language } from '#lib/supabase/database.types.ts';

/** As the database has it. */
export const MAX_ADDRESS = 200;

const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
const PREFIX = 'flyttapp:address-message:';

export type AddressTexts = Record<Language, string>;

const keptSchema = z.object({
	at: z.number(),
	/** The address the texts were written with. */
	address: z.string(),
	sv: z.string().optional(),
	en: z.string().optional()
});

/** Per member and home: two members may share a device. */
export const addressMessageKey = (userId: string, listingId: string) =>
	`${PREFIX}${userId}:${listingId}`;

/** The text with another address in place of the one it was written with. */
export const withAddress = (text: string, from: string, to: string) =>
	from ? text.replaceAll(from, () => to) : text;

/** What to store: only the texts that say something else than they began with, or null. */
export function keepAddressMessage(
	texts: AddressTexts,
	start: AddressTexts,
	address: string,
	now: number
): string | null {
	const changed = (['sv', 'en'] as const).filter(
		(language) => texts[language].trim() !== '' && texts[language] !== start[language]
	);
	if (changed.length === 0) return null;
	return JSON.stringify({
		at: now,
		address,
		...Object.fromEntries(changed.map((language) => [language, texts[language]]))
	});
}

/** The changed texts, with the address as it is now; null when there are none or they are too old. */
export function parseAddressMessage(
	raw: string | null,
	address: string,
	now: number
): Partial<AddressTexts> | null {
	if (!raw) return null;
	try {
		const kept = keptSchema.safeParse(JSON.parse(raw));
		if (!kept.success || now - kept.data.at >= KEPT_MS) return null;
		const { address: from, sv, en } = kept.data;
		return {
			...(sv && { sv: withAddress(sv, from, address) }),
			...(en && { en: withAddress(en, from, address) })
		};
	} catch {
		return null;
	}
}

/** Removes what is kept on this device: what is too old, or everything at sign-out. */
export function dropAddressMessages(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(PREFIX)) continue;
		if (which === 'all' || !parseAddressMessage(storage.getItem(key), '', now))
			storage.removeItem(key);
	}
}
