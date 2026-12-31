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

/** Small changes that wait to be sent, by what they are about: a later one replaces it. */
export type QuickChanges = Record<string, TickChange | TapeChange>;

export const quickKey = (change: TickChange | TapeChange) =>
	change.type === 'tape' ? `tape:${change.id}` : `tick:${change.what}:${change.id}:${change.end}`;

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
