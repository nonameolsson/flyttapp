import { z } from 'zod';

/**
 * Work on a suggested layout (spec 7.21) that a reload would lose, kept in sessionStorage: the
 * suggestions themselves are worked out again, as the same room and pieces always give the same.
 */

const PREFIX = 'layout:';
const place = z.object({ x: z.number(), y: z.number(), turn: z.number() });
const schema = z.object({
	/** The rooms it was made in; other rooms make it worthless. */
	rooms: z.string(),
	room: z.number().int().nonnegative(),
	/** The ticked pieces of each room that has been looked at. */
	ticks: z.record(z.string(), z.array(z.string())),
	aside: z.array(z.string()),
	/** Where everything stands in each suggestion; null before there are any. */
	all: z.array(z.record(z.string(), place.nullable())).nullable(),
	shown: z.number().int().nonnegative().nullable()
});
export type KeptLayout = z.infer<typeof schema>;

export const layoutKey = (listingId: string, plan: string) => `${PREFIX}${listingId}:${plan}`;

export function parseKeptLayout(raw: string | null, rooms: string): KeptLayout | null {
	if (!raw) return null;
	try {
		const kept = schema.safeParse(JSON.parse(raw));
		return kept.success && kept.data.rooms === rooms ? kept.data : null;
	} catch {
		return null;
	}
}

/** Removed when signed out. */
export function dropKeptLayouts(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) if (key?.startsWith(PREFIX)) storage.removeItem(key);
}
