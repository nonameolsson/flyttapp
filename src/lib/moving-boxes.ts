import { roomLabel, startingRooms } from '#lib/inspection.ts';
import {
	isEnd,
	roomNamed,
	DONE_AS,
	doneLabel,
	shownDone,
	TAPES,
	tapeLabel,
	type Done,
	type DoneAs,
	type DoneChange,
	type DoneRow,
	type MovingPiece,
	type MovingRoom,
	type QuickChanges,
	type Tape,
	type TapeChange,
	type TickChange,
	type TickRow,
	type Ticks
} from '#lib/moving-day.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, Listing } from '#lib/supabase/database.types.ts';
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
export const MAX_DAMAGE = 500;

export const BOX_MARKS = ['fragile', 'heavy', 'open_first'] as const;
export type BoxMark = (typeof BOX_MARKS)[number];

export const markLabel: Record<BoxMark, (locale?: Language) => string> = {
	fragile: (locale) => m.boxes_mark_fragile({}, { locale }),
	heavy: (locale) => m.boxes_mark_heavy({}, { locale }),
	open_first: (locale) => m.boxes_mark_open_first({}, { locale })
};

export type MovingBox = Record<BoxMark, boolean> &
	TickRow &
	DoneRow & {
		id: string;
		number: number;
		room: string | null;
		contents: string | null;
		/** What broke on the way. */
		damage: string | null;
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
export type BoxesState = {
	boxes: MovingBox[];
	photos: BoxPhoto[];
	/** Their letters and tape; rooms no box goes to any more are here too. */
	rooms: MovingRoom[];
	/** The furniture that comes along. */
	pieces: MovingPiece[];
};

/** What one tick, tape or decision changed: rows to put in place of those shown. */
export type BoxesPart = Partial<Pick<BoxesState, 'boxes' | 'rooms' | 'pieces'>>;

/** These rows in place of the ones with their ids. One that is not shown is left to the next read. */
export const withRows = <T extends { id: string }>(shown: T[], rows: T[] = []): T[] =>
	shown.map((one) => rows.find(({ id }) => id === one.id) ?? one);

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
	damage: string;
	done: Pick<Done, 'as'> | null;
};

/** The words of a query; `named` when it began as the app names a box: "låda 4". */
function searchWords(query: string): { words: string[]; named: boolean } {
	const lower = (text: string) => text.normalize('NFC').toLocaleLowerCase('sv');
	const words = lower(query)
		.split(/[\s,;#]+/)
		.filter(Boolean);
	const named = words[0] === lower(m.boxes_number({ number: '' })).trim();
	return { words: named ? words.slice(1) : words, named };
}

/** A word without its Swedish ending, so that "bryggaren" finds "bryggare". */
const stem = (word: string) =>
	/^(\p{L}{4,}?)(?:arna|erna|orna|en|et|ar|er|or|n|t|a|s)$/u.exec(word)?.[1] ?? word;

/** Without the dots and rings of å, ä and ö, and books as one of them: "bok" finds "Böcker". */
const plain = (text: string) =>
	text
		.replace(/[åäáà]/g, 'a')
		.replace(/[öóò]/g, 'o')
		.replace(/[éèê]/g, 'e')
		.replace(/bocker(?:na)?/g, 'bok');

/**
 * The boxes with every word somewhere: in what they hold, the room, a mark,
 * what became of them, what broke or the start of the number; when there are
 * none, with the words' endings left out, and then without the dots of å, ä and ö. A box with exactly the number typed comes first, and "låda 4" is that
 * box alone.
 */
export function searchBoxes<T extends Searchable>(boxes: readonly T[], query: string): T[] {
	const { words, named } = searchWords(query);
	if (words.length === 0) return [...boxes];
	const exact = words.length === 1 ? Number(words[0]) : NaN;
	const itself = boxes.filter(({ number }) => number === exact);
	if (named && itself.length > 0) return itself;
	const texts = new Map(
		boxes.map((box) => {
			const marks = BOX_MARKS.filter((mark) => box[mark]).map((mark) => markLabel[mark]());
			const done = box.done ? doneLabel[box.done.as]() : '';
			// "Trasig" and "sönder" find every box with something broken, whatever the note says.
			const broken = box.damage.trim()
				? [box.damage, m.boxes_damage_mark(), m.boxes_damage()].join('\n')
				: '';
			const text = [box.contents, box.room ?? '', ...marks, done, broken].join('\n');
			return [box, text.normalize('NFC').toLocaleLowerCase('sv')];
		})
	);
	const having = (wanted: string[], read = (text: string) => text) =>
		boxes.filter((box) =>
			wanted.every(
				(word) => read(texts.get(box)!).includes(word) || String(box.number).startsWith(word)
			)
		);
	let found = having(words);
	if (found.length === 0) found = having(words.map(stem));
	if (found.length === 0) found = having(words.map(plain).map(stem), plain);
	return found.sort((a, b) => Number(b.number === exact) - Number(a.number === exact));
}

/** How far into the contents a match may stand and still show in the list's two lines. */
const MATCH_IN_SIGHT = 40;

/** What a box holds on one line, from just before the first match, with each match on its own. */
export function matchParts(contents: string, query: string): { text: string; hit: boolean }[] {
	const text = contents.normalize('NFC').replace(/\s+/g, ' ').trim();
	const lower = text.toLocaleLowerCase('sv');
	const whole = [{ text, hit: false }];
	// A letter that changes length would move the marks.
	if (lower.length !== text.length) return whole;
	const hit = new Array<boolean>(text.length).fill(false);
	for (const word of searchWords(query).words) {
		let [where, term] = [lower, lower.includes(word) ? word : stem(word)];
		// Found without its dots; where that changes the length there is nothing to mark.
		if (!where.includes(term) && plain(lower).length === lower.length)
			[where, term] = [plain(lower), plain(word)];
		if (!where.includes(term)) term = stem(term);
		for (let at = where.indexOf(term); at >= 0; at = where.indexOf(term, at + term.length))
			hit.fill(true, at, at + term.length);
	}
	const first = hit.indexOf(true);
	if (first < 0) return whole;
	const start = first > MATCH_IN_SIGHT ? text.lastIndexOf(' ', first - 15) + 1 : 0;
	const parts = start > 0 ? [{ text: '… ', hit: false }] : [];
	for (let at = start; at < text.length;) {
		let end = at + 1;
		while (end < text.length && hit[end] === hit[at]) end += 1;
		parts.push({ text: text.slice(at, end), hit: hit[at] });
		at = end;
	}
	return parts;
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export type BoxFields = Partial<Record<BoxMark, boolean>> & {
	/** Only on a box a member adds. */
	number?: number;
	room?: string | null;
	contents?: string | null;
	damage?: string | null;
};

/** One change as the page posts it. */
export type BoxChange =
	| ({
			type: 'box';
			id: string;
			/** The contents, and the damage, that this member saw when writing. */
			was?: string;
			damage_was?: string;
	  } & BoxFields)
	| { type: 'remove_box'; id: string }
	| TickChange
	| TapeChange
	| DoneChange;

export type ParsedBoxChange = { ok: true; change: BoxChange } | { ok: false; problem: BoxProblem };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const isText = (value: unknown): value is string | null =>
	value === null || typeof value === 'string';

export const isBoxNumber = (value: unknown): value is number =>
	Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_BOX_NUMBER;

/** A time as the browser or the database writes it. */
const isTime = (value: unknown): value is string =>
	typeof value === 'string' && /^\d{4}-[\dT:.+Z-]{6,32}$/.test(value) && !isNaN(Date.parse(value));

function parseTick(
	id: string,
	{ what, end, at, was }: Record<string, unknown>
): ParsedBoxChange | null {
	if ((what !== 'box' && what !== 'piece') || !isEnd(end)) return null;
	if (at !== null && !isTime(at)) return null;
	if (was !== undefined && !isTime(was)) return null;
	return { ok: true, change: { type: 'tick', what, id, end, at, ...(was ? { was } : {}) } };
}

function parseDone(id: string, { as, at, was }: Record<string, unknown>): ParsedBoxChange | null {
	if ((as !== null && !DONE_AS.includes(as as DoneAs)) || !isTime(at)) return null;
	if (was !== undefined && !isTime(was)) return null;
	return {
		ok: true,
		change: { type: 'done', id, as: as as DoneAs | null, at, ...(was ? { was } : {}) }
	};
}

/** Checks a posted change. Empty text clears a field; the database checks the same. */
export function parseBoxChange(raw: unknown): ParsedBoxChange {
	const invalid: ParsedBoxChange = { ok: false, problem: 'invalid' };
	if (typeof raw !== 'object' || raw === null) return invalid;
	const { type, id, was, number, room, contents, ...rest } = raw as Record<string, unknown>;
	if (typeof id !== 'string' || !UUID.test(id)) return invalid;
	if (type === 'remove_box') return { ok: true, change: { type, id } };
	if (type === 'tick') return parseTick(id, { ...rest, was }) ?? invalid;
	if (type === 'done') return parseDone(id, { ...rest, was }) ?? invalid;
	if (type === 'tape') {
		const { tape } = rest;
		if (tape !== null && !TAPES.includes(tape as Tape)) return invalid;
		return { ok: true, change: { type, id, tape: tape as Tape | null } };
	}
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
	const { damage, damage_was } = rest;
	if (damage_was !== undefined) {
		if (typeof damage_was !== 'string') return invalid;
		change.damage_was = damage_was.trim();
	}
	if (damage !== undefined) {
		if (!isText(damage)) return invalid;
		const problem = textProblem(damage ?? '', MAX_DAMAGE);
		if (problem) return { ok: false, problem };
		change.damage = damage?.trim() || null;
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
	damage_was?: string;
	remove?: true;
	problem?: BoxProblem;
	/** Waits for the member to say what happens to the other's text. */
	theirs?: OtherContents;
	/** The box while its text was written, to make it again if the other member removes it. */
	of?: BoxCopy;
};

/** What a box says besides its contents. */
export type BoxCopy = Record<BoxMark, boolean> & { number: number; room: string | null };

/** A text whose box the other member removed while it was written. */
export type LostText = BoxCopy & { contents: string };

export type PendingBoxes = {
	boxes: Record<string, PendingBox>;
	/**
	 * Boxes whose number the other member took first, with the number that may
	 * be written on them. Stays until the member says that the box is changed.
	 */
	renumbered: Record<string, number>;
	/** Stays until the member has made the box again or thrown the text away. */
	lost: Record<string, LostText>;
	/** Ticks and tape. */
	quick: QuickChanges;
};

export const noPendingBoxes = (): PendingBoxes => ({
	boxes: {},
	renumbered: {},
	lost: {},
	quick: {}
});

/** The unsaved texts whose box is no longer among the saved ones. */
export function lostTexts(
	rows: readonly MovingBox[],
	pending: Pick<PendingBoxes, 'boxes'>
): Record<string, LostText> {
	const saved = new Set(rows.map((row) => row.id));
	return Object.fromEntries(
		Object.entries(pending.boxes).flatMap(([id, { number, remove, of, contents, was }]) =>
			saved.has(id) ||
			number !== undefined ||
			remove ||
			!of ||
			!contents?.trim() ||
			contents === was
				? []
				: [[id, { ...of, contents }]]
		)
	);
}

/** A box as the page shows it: the saved row with the member's unsaved changes over it. */
export type ShownBox = Record<BoxMark, boolean> & {
	id: string;
	number: number;
	room: string | null;
	contents: string;
	damage: string;
	unsaved: boolean;
	problem: BoxProblem | null;
	theirs: OtherContents | null;
	updatedBy: string | null;
	updatedAt: string | null;
	ticks: Ticks;
	/** What became of it in the new home; null while it is closed. */
	done: Done | null;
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
					damage: change?.damage !== undefined ? (change.damage ?? '') : (row?.damage ?? ''),
					fragile: change?.fragile ?? row?.fragile ?? false,
					heavy: change?.heavy ?? row?.heavy ?? false,
					open_first: change?.open_first ?? row?.open_first ?? false,
					unsaved: change !== undefined,
					problem: change?.problem ?? null,
					theirs: change?.theirs ?? null,
					updatedBy: row?.updated_by ?? null,
					updatedAt: row?.updated_at ?? null,
					...shownDone(row, pending.quick, id)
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
	return (
		Object.entries(pending.boxes).some(
			([box, change]) =>
				(id === undefined || box === id) &&
				(change.remove ||
					change.number !== undefined ||
					change.room !== undefined ||
					BOX_MARKS.some((mark) => change[mark] !== undefined))
		) || Object.values(pending.quick).some((change) => change.type === 'tape')
	);
}

// ---------------------------------------------------------------------------
// Kept on the device until saved
// ---------------------------------------------------------------------------

const KEPT_PREFIX = 'flyttapp:boxes:';
const OPENED_PREFIX = 'flyttapp:box-labels:';
const COPY_PREFIX = 'flyttapp:boxes-copy:';
const END_PREFIX = 'flyttapp:boxes-end:';
const ROOM_PREFIX = 'flyttapp:boxes-room:';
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
	const { boxes, renumbered, lost, quick } = kept;
	if (!isObject(boxes) || !isObject(renumbered)) return null;
	// The server checks every change again, so shape is enough here.
	return {
		boxes: Object.fromEntries(Object.entries(boxes).filter(([, v]) => isObject(v))),
		renumbered: Object.fromEntries(Object.entries(renumbered).filter(([, v]) => isBoxNumber(v))),
		lost: Object.fromEntries(
			Object.entries(isObject(lost) ? lost : {}).filter(([, v]) => isObject(v))
		),
		quick: Object.fromEntries(
			Object.entries(isObject(quick) ? quick : {}).filter(([, v]) => isObject(v))
		)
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
	return kept !== null && Object.keys({ ...kept.boxes, ...kept.lost, ...kept.quick }).length > 0;
}

/**
 * The page as it was last seen, kept on the phone during the move so that it
 * opens without reception (spec 7.19). The photos are left out: they are not
 * here to show.
 */
export type BoxesCopy = {
	listing: Pick<Listing, 'id' | 'title' | 'address' | 'type'>;
	boxes: BoxesState;
	moveOn: string | null;
	roomChoices: { rooms: string[]; fromPlan: boolean };
	/** The home's size in m², for how many boxes it usually fills; a copy from before it lacks it. */
	size?: number | null;
	timeZone: string;
	members: Record<string, string>;
	userId: string;
};

/** Changes with the shape of the copy, so that an older one is never shown. */
const COPY_VERSION = 1;

/** The home whose boxes are at this address. */
export const boxesAt = (pathname: string): string | null =>
	/^\/listings\/([^/]+)\/move\/boxes\/?$/.exec(pathname)?.[1] ?? null;

export const boxesCopyKey = (userId: string, listingId: string) =>
	`${COPY_PREFIX}${userId}:${listingId}`;

export function keepBoxesCopy(copy: BoxesCopy, now: number): string {
	const { boxes, members, ...rest } = copy;
	return JSON.stringify({
		v: COPY_VERSION,
		at: now,
		...rest,
		boxes: { ...boxes, photos: [] },
		// A member without a name is shown by email, which is not needed here.
		members: Object.fromEntries(Object.entries(members).filter(([, name]) => !name.includes('@')))
	});
}

/** The newest copy on this device, of this home's boxes or of any home's. */
export function boxesCopy(
	storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
	listingId: string | null,
	now = Date.now()
): { at: number; copy: BoxesCopy } | null {
	let newest: { at: number; copy: BoxesCopy } | null = null;
	for (let i = 0; i < storage.length; i += 1) {
		const key = storage.key(i);
		if (!key?.startsWith(COPY_PREFIX) || (listingId && !key.endsWith(`:${listingId}`))) continue;
		try {
			const { v, at, ...copy } = JSON.parse(storage.getItem(key) ?? '') as BoxesCopy & {
				v: number;
				at: number;
			};
			if (v !== COPY_VERSION || !(now - at < KEPT_MS) || (newest && newest.at >= at)) continue;
			newest = { at, copy };
		} catch {
			// Cut short or changed by hand: as if there were none.
		}
	}
	return newest;
}

/** Copies older than they may be shown, removed as the app is opened. */
export function dropOldBoxesCopies(storage: Store, now = Date.now()): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(COPY_PREFIX)) continue;
		const at = Number(/"at":(\d+)/.exec(storage.getItem(key) ?? '')?.[1]);
		if (!(now - at < KEPT_MS)) storage.removeItem(key);
	}
}

/** Which home this phone was last ticking for. */
export const boxesEndKey = (userId: string, listingId: string) =>
	`${END_PREFIX}${userId}:${listingId}`;

/** Which room this phone is packing for. */
export const packingRoomKey = (userId: string, listingId: string) =>
	`${ROOM_PREFIX}${userId}:${listingId}`;

/** Removes what is kept on this device: what is too old, or everything when a member signs out. */
export function dropKeptBoxes(storage: Store, which: 'old' | 'all', now = Date.now()): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (
			which === 'all' &&
			key &&
			[OPENED_PREFIX, END_PREFIX, ROOM_PREFIX].some((prefix) => key.startsWith(prefix))
		)
			storage.removeItem(key);
		// Whoever comes to the sign-in page may be someone else, and nothing is lost with it.
		if (key?.startsWith(COPY_PREFIX)) storage.removeItem(key);
		if (!key?.startsWith(KEPT_PREFIX)) continue;
		if (which === 'all' || !parseKeptBoxes(storage.getItem(key), now)) storage.removeItem(key);
	}
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** What a label says. Never what is in the box: anyone can read it in a stairwell. */
export type BoxLabel = {
	number: number;
	room: string | null;
	/** The room's letter, large; null leaves a frame to write it in. */
	letter: string | null;
	/** "Red tape", in words: the labels are black on white. */
	tape: string | null;
	marks: string[];
	url: string;
	/** Printed before the box is made: the marks are there to tick with a pen. */
	ahead?: boolean;
};

/** Each label this many times: a stacked box hides one of its sides. */
export const COPIES = 2;
/** The most labels that can be printed in advance at once. */
export const MAX_AHEAD = 100;
/** Labels to begin with, printed before anything is packed. */
export const AHEAD = 20;

/** The code goes by the number, which is what is written on the box and never changes. */
const labelUrl = (page: string, number: number) => `${page}?box=${number}`;

const copied = (labels: BoxLabel[], copies: number) =>
	labels.flatMap((label) => Array.from({ length: copies }, () => label));

/** One label per box when asked for, otherwise two. */
export const copiesWanted = (params: Pick<URLSearchParams, 'get'>) =>
	params.get('copies') === '1' ? 1 : COPIES;

export function boxLabels(
	boxes: readonly (Record<BoxMark, boolean> & Pick<MovingBox, 'number' | 'room'>)[],
	{
		wanted,
		locale,
		page,
		rooms,
		copies
	}: {
		wanted: LabelsWanted;
		locale: Language;
		page: string;
		rooms: readonly MovingRoom[];
		copies: number;
	}
): BoxLabel[] {
	const labels = boxes
		.filter(({ number }) => wanted(number))
		.sort((a, b) => a.number - b.number)
		.map((box) => {
			const room = roomNamed(rooms, box.room);
			return {
				number: box.number,
				room: box.room,
				letter: room?.letter ?? null,
				tape: room?.tape ? tapeLabel[room.tape](locale) : null,
				marks: BOX_MARKS.filter((mark) => box[mark]).map((mark) => markLabel[mark](locale)),
				url: labelUrl(page, box.number)
			};
		});
	return copied(labels, copies);
}

/**
 * The numbers to print before there are boxes: `count` of them from `from` on,
 * past those that boxes already have. Null when either cannot be read.
 */
export function numbersAhead(
	from: string,
	count: string,
	boxes: readonly { number: number }[]
): number[] | null {
	const [first, many] = [from, count].map((typed) =>
		/^\s*\d{1,3}\s*$/.test(typed) ? Number(typed) : NaN
	);
	if (!isBoxNumber(first) || !(many >= 1 && many <= MAX_AHEAD)) return null;
	const taken = new Set(boxes.map((box) => box.number));
	const numbers: number[] = [];
	for (let next = first; next <= MAX_BOX_NUMBER && numbers.length < many; next += 1)
		if (!taken.has(next)) numbers.push(next);
	return numbers;
}

/** Labels with space to write the room by hand. */
export function blankLabels(
	numbers: readonly number[],
	{ page, copies, locale }: { page: string; copies: number; locale: Language }
): BoxLabel[] {
	return copied(
		numbers.map((number) => ({
			number,
			room: null,
			letter: null,
			tape: null,
			marks: BOX_MARKS.map((mark) => markLabel[mark](locale)),
			url: labelUrl(page, number),
			ahead: true
		})),
		copies
	);
}

/** Which numbers get a label. */
export type LabelsWanted = (number: number) => boolean;

/**
 * The numbers to print, as the fields or the address say it: `numbers` for
 * just those, or `from` and `to`, where an empty one is the first or the last
 * box and "12-14" in the first is both. Names the field that is not a number,
 * so that a slip of the finger never prints every label.
 */
export function labelsWanted(
	params: Pick<URLSearchParams, 'get'>
): { wanted: LabelsWanted } | { wrong: 'from' | 'to' } {
	const read = (name: string) => params.get(name)?.trim() ?? '';
	const listed = read('numbers');
	if (listed) {
		const numbers = new Set(listed.split(',').map(Number));
		return { wanted: (number) => numbers.has(number) };
	}
	let [from, to] = [read('from'), read('to')];
	const both = /^(\d{1,3})\s*[-–]\s*(\d{1,3})$/.exec(from);
	if (both && !to) [, from, to] = both;
	const ok = (typed: string) => typed === '' || (/^\d{1,3}$/.test(typed) && Number(typed) > 0);
	if (!ok(from)) return { wrong: 'from' };
	if (!ok(to)) return { wrong: 'to' };
	const ends = [Number(from || 1), Number(to || MAX_BOX_NUMBER)];
	return { wanted: (number) => number >= Math.min(...ends) && number <= Math.max(...ends) };
}

/** Which labels have been opened on this device, to offer the others first. */
export function openedLabelsKey(userId: string, listingId: string): string {
	return `${OPENED_PREFIX}${userId}:${listingId}`;
}

export function parseOpenedLabels(raw: string | null): number[] {
	try {
		const kept: unknown = JSON.parse(raw ?? '[]');
		return Array.isArray(kept) ? kept.filter(isBoxNumber) : [];
	} catch {
		return [];
	}
}

/** Sorted numbers in few words: "3, 7–9 och 12". */
export function numberRanges(numbers: readonly number[], locale: Language): string {
	const runs: [number, number][] = [];
	for (const number of numbers) {
		const last = runs.at(-1);
		if (last?.[1] === number - 1) last[1] = number;
		else runs.push([number, number]);
	}
	return new Intl.ListFormat(locale).format(
		runs.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`))
	);
}

/** The room of the nearest box before this one, which the next often shares. */
export function roomBefore<T extends { number: number; room: string | null }>(
	boxes: readonly T[],
	number: number
): { room: string; number: number } | null {
	const before = boxes.filter((box) => box.number < number && box.room);
	const last = before.reduce<T | null>((a, b) => (a && a.number > b.number ? a : b), null);
	return last?.room ? { room: last.room, number: last.number } : null;
}
