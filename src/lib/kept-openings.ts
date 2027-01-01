import { z } from 'zod';
import type { Point, Room } from '#lib/furniture.ts';
import type { Line } from '#lib/plan-model.ts';

/**
 * Windows, doors and the balcony that a member is correcting (spec 7.21), kept in sessionStorage
 * until they are saved or cancelled, so that a reload loses nothing.
 */

export type OpeningsDraft = {
	windows: { id: string; line: Line; cm: number }[];
	doors: { id: string; at: Point; was: Point | null; cm: number | null; isFront: boolean }[];
	rooms: Room[];
};
export type KeptOpenings = {
	/** What was saved when it was begun; anything else saved since makes it worthless. */
	began: string;
	draft: OpeningsDraft;
	/** How many have had an id. */
	count: number;
};

const PREFIX = 'openings:';
const point = z.object({ x: z.number(), y: z.number() });
const line = z.object({ x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() });
const schema = z.object({
	began: z.string(),
	draft: z.object({
		windows: z.array(z.object({ id: z.string(), line, cm: z.number() })),
		doors: z.array(
			z.object({
				id: z.string(),
				at: point,
				was: point.nullable(),
				cm: z.number().nullable(),
				isFront: z.boolean()
			})
		),
		rooms: z.array(line.extend({ name: z.string() }))
	}),
	count: z.number().int().nonnegative()
});

export const openingsKey = (listingId: string, plan: string) => `${PREFIX}${listingId}:${plan}`;

export function parseKeptOpenings(raw: string | null): KeptOpenings | null {
	if (!raw) return null;
	try {
		const kept: unknown = JSON.parse(raw);
		// As it was written: what has changed is told by comparing the text of it.
		return schema.safeParse(kept).success ? (kept as KeptOpenings) : null;
	} catch {
		return null;
	}
}

/** Removed when signed out. */
export function dropKeptOpenings(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) if (key?.startsWith(PREFIX)) storage.removeItem(key);
}
