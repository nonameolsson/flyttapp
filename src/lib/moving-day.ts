import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';

/**
 * Moving day (issues #378, #379 and #355, spec 7.19): the letter and tape of
 * each room, reading the code on a label, and ticking off what has left the old
 * home and reached the new one. Pure, so it can be tested.
 */

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

/** As the database says (the moving day migration). */
export const TAPES = [
	'red',
	'blue',
	'green',
	'yellow',
	'orange',
	'pink',
	'purple',
	'brown',
	'black',
	'white',
	'silver'
] as const;
export type Tape = (typeof TAPES)[number];

export const tapeLabel: Record<Tape, (locale?: Language) => string> = {
	red: (locale) => m.boxes_tape_red({}, { locale }),
	blue: (locale) => m.boxes_tape_blue({}, { locale }),
	green: (locale) => m.boxes_tape_green({}, { locale }),
	yellow: (locale) => m.boxes_tape_yellow({}, { locale }),
	orange: (locale) => m.boxes_tape_orange({}, { locale }),
	pink: (locale) => m.boxes_tape_pink({}, { locale }),
	purple: (locale) => m.boxes_tape_purple({}, { locale }),
	brown: (locale) => m.boxes_tape_brown({}, { locale }),
	black: (locale) => m.boxes_tape_black({}, { locale }),
	white: (locale) => m.boxes_tape_white({}, { locale }),
	silver: (locale) => m.boxes_tape_silver({}, { locale })
};

/** The database gives the letter, when the first box goes to the room. */
export type MovingRoom = { id: string; name: string; letter: string; tape: Tape | null };

const same = (a: string, b: string) =>
	a.trim().toLocaleLowerCase('sv') === b.trim().toLocaleLowerCase('sv');

/** The room with this name; null when it has no letter yet, as before the first save. */
export function roomNamed<T extends Pick<MovingRoom, 'name'>>(
	rooms: readonly T[],
	name: string | null
): T | null {
	return (name && rooms.find((room) => same(room.name, name))) || null;
}

/** The rooms that boxes go to now, in the order of their letters. */
export function roomsInUse<T extends Pick<MovingRoom, 'name' | 'letter'>>(
	rooms: readonly T[],
	boxes: readonly { room: string | null }[]
): T[] {
	return rooms
		.filter((room) => boxes.some((box) => box.room && same(box.room, room.name)))
		.sort((a, b) => a.letter.localeCompare(b.letter, 'sv', { numeric: true }));
}

// ---------------------------------------------------------------------------
// The code on a label
// ---------------------------------------------------------------------------

/** A box of this move by its number, a box of another move, or some other code. */
export type ScannedCode = { number: number } | 'other_move' | 'other';

/**
 * What a code says. Whatever address the app had when the label was printed
 * counts, as the home's id in it is this move's own.
 */
export function readCode(text: string, listingId: string): ScannedCode {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return 'other';
	}
	const home = /^\/listings\/([^/]+)\/move\/boxes\/?$/.exec(url.pathname)?.[1];
	const number = url.searchParams.get('box') ?? '';
	if (!home || !/^[1-9]\d{0,2}$/.test(number)) return 'other';
	return home.toLowerCase() === listingId.toLowerCase() ? { number: Number(number) } : 'other_move';
}

// ---------------------------------------------------------------------------
// Ticks
// ---------------------------------------------------------------------------

/** The old home, which things go out of, and the new one, which they come in to. */
export const ENDS = ['out', 'in'] as const;
export type End = (typeof ENDS)[number];
export const isEnd = (value: unknown): value is End => value === 'out' || value === 'in';

export type TickRow = {
	out_at: string | null;
	out_by: string | null;
	in_at: string | null;
	in_by: string | null;
};

/** A piece of furniture that comes along. */
export type MovingPiece = TickRow & { id: string; name: string };

export type TickChange = {
	type: 'tick';
	what: 'box' | 'piece';
	id: string;
	end: End;
	/** When it was ticked, or null to take the tick back. */
	at: string | null;
	/** Taking back: the newest tick the member saw, so that a later one stays. */
	was?: string;
};

export type TapeChange = { type: 'tape'; id: string; tape: Tape | null };

/** What becomes of a box in the new home (issue #380). */
export const DONE_AS = ['unpacked', 'stored', 'given'] as const;
export type DoneAs = (typeof DONE_AS)[number];

export const doneLabel: Record<DoneAs, (locale?: Language) => string> = {
	unpacked: (locale) => m.boxes_done_unpacked({}, { locale }),
	stored: (locale) => m.boxes_done_stored({}, { locale }),
	given: (locale) => m.boxes_done_given({}, { locale })
};

export type DoneRow = { done_as: DoneAs | null; done_at: string | null; done_by: string | null };

export type DoneChange = {
	type: 'done';
	/** The box. */
	id: string;
	/** Null opens it again. */
	as: DoneAs | null;
	at: string;
	/** Opening again: when what the member saw was done, so that a later one stays. */
	was?: string;
};

export type QuickChange = TickChange | TapeChange | DoneChange;

/** Small changes that wait to be sent, by what they are about: a later one replaces it. */
export type QuickChanges = Record<string, QuickChange>;

export const quickKey = (change: QuickChange) =>
	change.type === 'tick'
		? `tick:${change.what}:${change.id}:${change.end}`
		: `${change.type}:${change.id}`;

export type Tick = { at: string; by: string | null; waiting: boolean };
export type Ticks = Record<End, Tick | null>;

/** The saved ticks with this phone's unsent ones over them, by the database's own rules. */
export function shownTicks(
	row: TickRow | undefined,
	quick: QuickChanges,
	what: TickChange['what'],
	id: string
): Ticks {
	const saved = (at: string | null | undefined, by: string | null | undefined): Tick | null =>
		at ? { at, by: by ?? null, waiting: false } : null;
	const ticks: Ticks = {
		out: saved(row?.out_at, row?.out_by),
		in: saved(row?.in_at, row?.in_by)
	};
	const change = (end: End) => {
		const one = quick[`tick:${what}:${id}:${end}`];
		return one?.type === 'tick' ? one : undefined;
	};
	const [out, arrived] = [change('out'), change('in')];
	if (out?.at) ticks.out ??= { at: out.at, by: null, waiting: true };
	else if (out && !newer(ticks, out.was)) ticks.out = ticks.in = null;
	if (arrived?.at) {
		ticks.in ??= { at: arrived.at, by: null, waiting: true };
		ticks.out ??= ticks.in;
	} else if (arrived && !newer({ out: null, in: ticks.in }, arrived.was)) {
		if (ticks.in?.at === ticks.out?.at) ticks.out = null;
		ticks.in = null;
	}
	return ticks;
}

export type Done = Tick & { as: DoneAs };

/**
 * A box's ticks and what became of it, with this phone's unsent changes over the
 * saved ones, by the rules of the database's `stamp_moving_done()`.
 */
export function shownDone(
	row: (TickRow & DoneRow) | undefined,
	quick: QuickChanges,
	id: string
): { ticks: Ticks; done: Done | null } {
	const ticks = shownTicks(row, quick, 'box', id);
	const saved: Done | null =
		row?.done_as && row.done_at
			? { as: row.done_as, at: row.done_at, by: row.done_by, waiting: false }
			: null;
	const change = quick[`done:${id}`];
	// Taken back at either door: it is not here to be unpacked.
	let done = ticks.in ? saved : null;
	if (change?.type !== 'done') return { ticks, done };
	const newerSaved = (than: string) => done && Date.parse(done.at) > Date.parse(than);
	if (change.as) {
		if (!newerSaved(change.at)) done = { as: change.as, at: change.at, by: null, waiting: true };
		ticks.in ??= { at: change.at, by: null, waiting: true };
		ticks.out ??= ticks.in;
	} else if (!(change.was && newerSaved(change.was))) {
		// Done was the only word that it had come.
		if (done && ticks.in?.at === done.at) {
			if (ticks.out?.at === ticks.in.at) ticks.out = null;
			ticks.in = null;
		}
		done = null;
	}
	return { ticks, done };
}

// ---------------------------------------------------------------------------
// Unpacking
// ---------------------------------------------------------------------------

/** Where the household sleeps, washes and eats comes first (spec 7.19). */
const ROOM_ORDER = [/sovrum|bedroom/, /bad|dusch|toalett|\bwc\b|bath|shower|toilet/, /kök|kitchen/];
const STORAGE = /förråd|källare|vind|garage|storage|basement|attic/;

function roomRank(room: string | null): number {
	if (!room) return ROOM_ORDER.length + 1;
	const name = room.toLocaleLowerCase('sv');
	if (STORAGE.test(name)) return ROOM_ORDER.length + 2;
	const at = ROOM_ORDER.findIndex((words) => words.test(name));
	return at < 0 ? ROOM_ORDER.length : at;
}

export type UnpackGroup<T> = {
	/** `first` for the boxes to open first; the rest are by room. */
	first: boolean;
	room: string | null;
	boxes: T[];
	/** Boxes for this room among those to open first, still closed. */
	alsoFirst: number;
};

/** The boxes in the order to unpack them: those to open first, then room by room. */
export function unpackGroups<
	T extends { number: number | null; room: string | null; first: boolean; done: Done | null }
>(boxes: readonly T[]): UnpackGroup<T>[] {
	const first = boxes.filter((box) => box.first);
	const rooms = new Map<string, UnpackGroup<T>>();
	for (const box of boxes) {
		const key = box.room?.trim().toLocaleLowerCase('sv') ?? '';
		const group = rooms.get(key) ?? { first: false, room: box.room, boxes: [], alsoFirst: 0 };
		rooms.set(key, group);
		if (!box.first) group.boxes.push(box);
		else if (!box.done) group.alsoFirst += 1;
	}
	const byRoom = [...rooms.values()]
		.filter((group) => group.boxes.length > 0)
		.sort(
			(a, b) =>
				roomRank(a.room) - roomRank(b.room) ||
				(a.room ?? '').localeCompare(b.room ?? '', 'sv', { numeric: true })
		);
	return first.length > 0
		? [{ first: true, room: null, boxes: first, alsoFirst: 0 }, ...byRoom]
		: byRoom;
}

/** Unpacking is offered from the day of the move, or once a box is in the new home. */
export function unpackOffered(
	moveOn: string | null,
	today: string,
	boxes: readonly { ticks: Ticks }[]
): boolean {
	return (
		boxes.length > 0 &&
		(boxes.some(({ ticks }) => ticks.in) || (moveOn !== null && moveOn <= today))
	);
}

/** Whether there is a tick later than the one the member took back. */
function newer(ticks: Ticks, was: string | undefined): boolean {
	return (
		was !== undefined &&
		ENDS.some((end) => ticks[end] !== null && Date.parse(ticks[end].at) > Date.parse(was))
	);
}

/** The latest of the ticks that go when the one at this end is taken back. */
export function lastSeen(ticks: Ticks, end: End): string | undefined {
	const seen = [ticks.in, end === 'out' ? ticks.out : null].filter((tick) => tick !== null);
	return seen.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.at;
}

/** The tick that is next: out of the old home, then into the new one. */
export function nextEnd(ticks: Ticks): End | null {
	return ticks.in ? null : ticks.out ? 'in' : 'out';
}

/** How long before the day of the move a box's own page offers to tick it. */
const DAYS_BEFORE = 2;

/** Whether a box's page offers to tick it: near the day, or once anything is ticked. */
export function ticksOffered(
	moveOn: string | null,
	today: string,
	items: readonly { ticks: Ticks }[]
): boolean {
	if (items.some(({ ticks }) => ticks.out)) return true;
	if (!moveOn) return false;
	return Date.parse(moveOn) - Date.parse(today) <= DAYS_BEFORE * 24 * 60 * 60 * 1000;
}

/**
 * Whether the household ticks things out of the old home. If it only ticks at
 * the new one, nothing is said about what has not been carried out.
 */
export function ticksOut(items: readonly { ticks: Ticks }[]): boolean {
	return items.some(({ ticks }) => ticks.out && ticks.out.at !== ticks.in?.at);
}
