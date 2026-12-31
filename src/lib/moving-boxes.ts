import { roomLabel, startingRooms } from '#lib/inspection.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';
import { textProblem } from '#lib/viewing.ts';

/**
 * Moving boxes (issue #354, spec 7.19): what a box holds, its number, the rooms
 * to choose from, the search and the labels. Pure, so it can be tested; the
 * browser's queue of unsaved changes is `box-sync.svelte.ts` beside the page.
 */

/** As the database says (the boxes' migration). */
export const MAX_BOXES = 200;
export const MAX_BOX_PHOTOS = 120;
export const MAX_BOX_NUMBER = 999;
export const MAX_BOX_ROOM = 60;
export const MAX_CONTENTS = 1000;

export const BOX_MARKS = ['fragile', 'heavy', 'open_first'] as const;
export type BoxMark = (typeof BOX_MARKS)[number];

export const markLabel: Record<BoxMark, (locale?: Language) => string> = {
	fragile: (locale) => m.boxes_mark_fragile({}, { locale }),
	heavy: (locale) => m.boxes_mark_heavy({}, { locale }),
	open_first: (locale) => m.boxes_mark_open_first({}, { locale })
};

export type MovingBox = Record<BoxMark, boolean> & {
	id: string;
	number: number;
	room: string | null;
	contents: string | null;
	updated_by: string | null;
	updated_at: string;
};

export type BoxPhoto = {
	id: string;
	box_id: string;
	taken_at: string;
	uploaded_by: string | null;
};

/** What both phones show: the page's endpoint answers with it. */
export type BoxesState = { boxes: MovingBox[]; photos: BoxPhoto[] };

export type BoxProblem = 'invalid' | 'personnummer' | 'full';

/** The next free number: after the highest, or the first gap when those are used up. */
export function nextNumber(boxes: readonly { number: number }[]): number {
	const taken = new Set(boxes.map((box) => box.number));
	const next = Math.max(0, ...taken) + 1;
	if (next <= MAX_BOX_NUMBER) return next;
	let gap = 1;
	while (taken.has(gap)) gap += 1;
	return gap;
}

/**
 * The rooms to choose from: those of the floor plans when there are any (a list
 * of names per plan), otherwise what a home of this size usually has. Rooms
 * with the same name on one plan get numbers, and a storage room is always there.
 */
export function roomChoices(plans: readonly (readonly string[])[], roomCount: number | null) {
	const most = new Map<string, { name: string; count: number }>();
	for (const names of plans) {
		const here = new Map<string, { name: string; count: number }>();
		for (const raw of names) {
			const name = raw.trim();
			if (!name) continue;
			const key = name.toLocaleLowerCase('sv');
			const known = here.get(key);
			here.set(key, { name: known?.name ?? name, count: (known?.count ?? 0) + 1 });
		}
		// The same home drawn twice has each room once more, not twice as many.
		for (const [key, room] of here)
			if (room.count > (most.get(key)?.count ?? 0)) most.set(key, room);
	}
	const fromPlan = most.size > 0;
	const rooms = fromPlan
		? [...most.values()].flatMap(({ name, count }) =>
				count === 1 ? [name] : Array.from({ length: count }, (_, i) => `${name} ${i + 1}`)
			)
		: startingRooms(roomCount, () => '').map((room) => roomLabel({ ...room, name: null }));
	const storage = m.boxes_room_storage();
	return { rooms: withRooms(rooms, [storage]), fromPlan };
}

/** The rooms, and the others that are not among them yet. */
export function withRooms(rooms: readonly string[], others: readonly (string | null)[]): string[] {
	const all = [...rooms];
	const known = new Set(all.map((room) => room.toLocaleLowerCase('sv')));
	for (const room of others) {
		if (!room || known.has(room.toLocaleLowerCase('sv'))) continue;
		known.add(room.toLocaleLowerCase('sv'));
		all.push(room);
	}
	return all;
}

type Searchable = Record<BoxMark, boolean> & {
	number: number;
	room: string | null;
	contents: string;
};

/**
 * The boxes with every word somewhere: in what they hold, the room, a mark or
 * the start of the number. A box with exactly the number typed comes first.
 */
export function searchBoxes<T extends Searchable>(boxes: readonly T[], query: string): T[] {
	const text = query.normalize('NFC').toLocaleLowerCase('sv');
	const words = text.split(/[\s,;#]+/).filter(Boolean);
	if (words.length === 0) return [...boxes];
	const found = boxes.filter((box) => {
		const marks = BOX_MARKS.filter((mark) => box[mark]).map((mark) => markLabel[mark]());
		const held = [box.contents, box.room ?? '', ...marks]
			.join('\n')
			.normalize('NFC')
			.toLocaleLowerCase('sv');
		return words.every((word) => held.includes(word) || String(box.number).startsWith(word));
	});
	const exact = words.length === 1 ? Number(words[0]) : NaN;
	return found.sort((a, b) => Number(b.number === exact) - Number(a.number === exact));
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export type BoxFields = Partial<Record<BoxMark, boolean>> & {
	/** Only on a box a member adds. */
	number?: number;
	room?: string | null;
	contents?: string | null;
};

/** One change as the page posts it. */
export type BoxChange =
	({ type: 'box'; id: string; was?: string } & BoxFields) | { type: 'remove_box'; id: string };

export type ParsedBoxChange = { ok: true; change: BoxChange } | { ok: false; problem: BoxProblem };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const isText = (value: unknown): value is string | null =>
	value === null || typeof value === 'string';

export const isBoxNumber = (value: unknown): value is number =>
	Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_BOX_NUMBER;

/** Checks a posted change. Empty text clears a field; the database checks the same. */
export function parseBoxChange(raw: unknown): ParsedBoxChange {
	const invalid: ParsedBoxChange = { ok: false, problem: 'invalid' };
	if (typeof raw !== 'object' || raw === null) return invalid;
	const { type, id, was, number, room, contents, ...rest } = raw as Record<string, unknown>;
	if (typeof id !== 'string' || !UUID.test(id)) return invalid;
	if (type === 'remove_box') return { ok: true, change: { type, id } };
	if (type !== 'box') return invalid;

	const change: Extract<BoxChange, { type: 'box' }> = { type, id };
	if (number !== undefined) {
		if (!isBoxNumber(number)) return invalid;
		change.number = number;
	}
	if (was !== undefined) {
		if (typeof was !== 'string') return invalid;
		change.was = was.trim();
	}
	if (room !== undefined) {
		if (!isText(room)) return invalid;
		const problem = textProblem(room ?? '', MAX_BOX_ROOM);
		if (problem) return { ok: false, problem };
		change.room = room?.trim() || null;
	}
	if (contents !== undefined) {
		if (!isText(contents)) return invalid;
		const problem = textProblem(contents ?? '', MAX_CONTENTS);
		if (problem) return { ok: false, problem };
		change.contents = contents?.trim() || null;
	}
	for (const mark of BOX_MARKS) {
		const value = rest[mark];
		if (value === undefined) continue;
		if (typeof value !== 'boolean') return invalid;
		change[mark] = value;
	}
	return { ok: true, change };
}

// ---------------------------------------------------------------------------
// Changes not saved yet
// ---------------------------------------------------------------------------

/** What the other member wrote in a box while this member wrote theirs. */
export type OtherContents = { contents: string; by: string | null };

export type PendingBox = BoxFields & {
	/** The saved contents this member saw when writing theirs. */
	was?: string;
	remove?: true;
	problem?: BoxProblem;
	/** Waits for the member to say what happens to the other's text. */
	theirs?: OtherContents;
};

export type PendingBoxes = {
	boxes: Record<string, PendingBox>;
	/**
	 * Boxes whose number the other member took first, with the number that may
	 * be written on them. Stays until the member says that the box is changed.
	 */
	renumbered: Record<string, number>;
};

export const noPendingBoxes = (): PendingBoxes => ({ boxes: {}, renumbered: {} });

/** A box as the page shows it: the saved row with the member's unsaved changes over it. */
export type ShownBox = Record<BoxMark, boolean> & {
	id: string;
	number: number;
	room: string | null;
	contents: string;
	unsaved: boolean;
	problem: BoxProblem | null;
	theirs: OtherContents | null;
	updatedBy: string | null;
	updatedAt: string | null;
};

export function shownBoxes(rows: readonly MovingBox[], pending: PendingBoxes): ShownBox[] {
	const saved = new Map(rows.map((row) => [row.id, row]));
	const ids = [...saved.keys(), ...Object.keys(pending.boxes).filter((id) => !saved.has(id))];
	return ids
		.flatMap((id): ShownBox[] => {
			const row = saved.get(id);
			const change = pending.boxes[id];
			const number = row?.number ?? change?.number;
			// A change to a box that is gone adds no box.
			if (change?.remove || number === undefined) return [];
			return [
				{
					id,
					number,
					room: change?.room !== undefined ? change.room : (row?.room ?? null),
					contents:
						change?.contents !== undefined ? (change.contents ?? '') : (row?.contents ?? ''),
					fragile: change?.fragile ?? row?.fragile ?? false,
					heavy: change?.heavy ?? row?.heavy ?? false,
					open_first: change?.open_first ?? row?.open_first ?? false,
					unsaved: change !== undefined,
					problem: change?.problem ?? null,
					theirs: change?.theirs ?? null,
					updatedBy: row?.updated_by ?? null,
					updatedAt: row?.updated_at ?? null
				}
			];
		})
		.sort((a, b) => a.number - b.number);
}

/** The open box, by the id the page links with or the number on a label. */
export function openBox<T extends { id: string; number: number }>(
	boxes: readonly T[],
	asked: string | null
): T | null {
	if (!asked) return null;
	return boxes.find((box) => box.id === asked || String(box.number) === asked) ?? null;
}

/**
 * Whether something a label says is not saved yet, on one box or on any: the
 * PDF is made from what the server has. What is in a box is never on a label.
 */
export function labelWaits(pending: PendingBoxes, id?: string): boolean {
	return Object.entries(pending.boxes).some(
		([box, change]) =>
			(id === undefined || box === id) &&
			(change.remove ||
				change.number !== undefined ||
				change.room !== undefined ||
				BOX_MARKS.some((mark) => change[mark] !== undefined))
	);
}

// ---------------------------------------------------------------------------
// Kept on the device until saved
// ---------------------------------------------------------------------------

const KEPT_PREFIX = 'flyttapp:boxes:';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;

/** Per member as well as per listing: two members may share a device. */
export function keptBoxesKey(userId: string, listingId: string): string {
	return `${KEPT_PREFIX}${userId}:${listingId}`;
}

export function keepBoxes(pending: PendingBoxes, now: number): string {
	return JSON.stringify({ at: now, ...pending });
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** What was kept, or null when there is nothing, it is too old or it does not fit any more. */
export function parseKeptBoxes(raw: string | null, now: number): PendingBoxes | null {
	if (!raw) return null;
	let kept: unknown;
	try {
		kept = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isObject(kept) || typeof kept.at !== 'number' || now - kept.at >= KEPT_MS) return null;
	const { boxes, renumbered } = kept;
	if (!isObject(boxes) || !isObject(renumbered)) return null;
	// The server checks every change again, so shape is enough here.
	return {
		boxes: Object.fromEntries(Object.entries(boxes).filter(([, v]) => isObject(v))),
		renumbered: Object.fromEntries(Object.entries(renumbered).filter(([, v]) => isBoxNumber(v)))
	} as PendingBoxes;
}

/** Whether this device holds changes the server does not have. */
export function hasKeptBoxes(
	storage: Pick<Storage, 'getItem'>,
	userId: string,
	listingId: string,
	now = Date.now()
): boolean {
	const kept = parseKeptBoxes(storage.getItem(keptBoxesKey(userId, listingId)), now);
	return kept !== null && Object.keys(kept.boxes).length > 0;
}

/** Removes what is kept on this device: what is too old, or everything when a member signs out. */
export function dropKeptBoxes(storage: Store, which: 'old' | 'all', now = Date.now()): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(KEPT_PREFIX)) continue;
		if (which === 'all' || !parseKeptBoxes(storage.getItem(key), now)) storage.removeItem(key);
	}
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** What a label says. Never what is in the box: anyone can read it in a stairwell. */
export type BoxLabel = { number: number; room: string | null; marks: string[]; url: string };

export function boxLabels(
	boxes: readonly (Record<BoxMark, boolean> & Pick<MovingBox, 'number' | 'room'>)[],
	{ from, to, locale, page }: { from: number; to: number; locale: Language; page: string }
): BoxLabel[] {
	return boxes
		.filter(({ number }) => number >= from && number <= to)
		.sort((a, b) => a.number - b.number)
		.map((box) => ({
			number: box.number,
			room: box.room,
			marks: BOX_MARKS.filter((mark) => box[mark]).map((mark) => markLabel[mark](locale)),
			// By number, which is what is written on the box and never changes.
			url: `${page}?box=${box.number}`
		}));
}

/** The numbers to print, from the address: all of them unless it says otherwise. */
export function labelRange(params: Pick<URLSearchParams, 'get'>): { from: number; to: number } {
	const read = (name: string, otherwise: number) => {
		const typed = params.get(name)?.trim() ?? '';
		return /^\d{1,3}$/.test(typed) ? Number(typed) : otherwise;
	};
	const [from, to] = [read('from', 1), read('to', MAX_BOX_NUMBER)];
	return from <= to ? { from, to } : { from: to, to: from };
}
