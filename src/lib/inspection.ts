import { m } from '#lib/paraglide/messages.js';
import type { InspectionRoomKind, Language } from '#lib/supabase/database.types.ts';
import { textProblem } from '#lib/viewing.ts';

/**
 * The move-in inspection (issue #224, spec 7.19): the new home room by room, the
 * meter readings, the keys, and faults found later. Pure, so it can be tested;
 * the browser's queue of unsaved changes is `inspection-sync.svelte.ts` beside
 * the page.
 */

export const ROOM_KINDS = [
	'hall',
	'kitchen',
	'bathroom',
	'living_room',
	'bedroom',
	'other'
] as const satisfies readonly InspectionRoomKind[];

export const CONDITIONS = ['good', 'faults'] as const;
export type Condition = (typeof CONDITIONS)[number];

/** As the database says (the inspection's migration). */
export const MAX_ROOMS = 30;
export const MAX_FAULTS = 100;
export const MAX_INSPECTION_PHOTOS = 80;
export const MAX_ROOM_NAME = 60;
export const MAX_ROOM_NOTE = 1000;
export const MAX_FAULT = 500;
export const MAX_READING = 40;
export const MAX_COUNT = 99;
/** The most bedrooms a new inspection starts with. */
const MAX_BEDROOMS = 6;
/** When the page suggests a last look: BoligPortal collects faults for this long. */
export const LAST_LOOK_DAYS = 14;

export type InspectionRoom = {
	id: string;
	kind: InspectionRoomKind;
	number: number | null;
	name: string | null;
	position: number;
	condition: Condition | null;
	note: string | null;
	updated_by: string | null;
	updated_at: string;
};

export type InspectionFault = {
	id: string;
	room_id: string | null;
	body: string;
	found_on: string;
	created_by: string | null;
	created_at: string;
};

export const DETAIL_TEXTS = ['electricity', 'water', 'heating'] as const;
export const DETAIL_COUNTS = ['keys', 'tags'] as const;
export type DetailText = (typeof DETAIL_TEXTS)[number];
export type DetailCount = (typeof DETAIL_COUNTS)[number];
export type DetailField = 'inspected_on' | DetailText | DetailCount;

export type InspectionDetails = {
	inspected_on: string;
	electricity: string | null;
	water: string | null;
	heating: string | null;
	keys: number | null;
	tags: number | null;
};

export type InspectionPhoto = {
	id: string;
	room_id: string | null;
	fault_id: string | null;
	taken_at: string;
	uploaded_by: string | null;
};

/** What both phones show: the page's endpoint answers with it. */
export type InspectionState = {
	details: InspectionDetails;
	rooms: InspectionRoom[];
	faults: InspectionFault[];
	photos: InspectionPhoto[];
};

export type InspectionProblem = 'invalid' | 'personnummer' | 'full';

export const kindLabel: Record<InspectionRoomKind, (locale?: Language) => string> = {
	hall: (locale) => m.inspection_room_hall({}, { locale }),
	kitchen: (locale) => m.inspection_room_kitchen({}, { locale }),
	bathroom: (locale) => m.inspection_room_bathroom({}, { locale }),
	living_room: (locale) => m.inspection_room_living_room({}, { locale }),
	bedroom: (locale) => m.inspection_room_bedroom({}, { locale }),
	other: (locale) => m.inspection_room_other({}, { locale })
};

/**
 * The member's own name for a room, or what the app calls its kind, in the
 * reader's language unless another is asked for.
 */
export function roomLabel(
	room: Pick<InspectionRoom, 'kind' | 'number' | 'name'>,
	locale?: Language
): string {
	if (room.name) return room.name;
	const label = kindLabel[room.kind](locale);
	return room.number ? `${label} ${room.number}` : label;
}

/**
 * The rooms a new inspection starts with. A Swedish room count leaves out the
 * kitchen and bathroom: a "3 rum" home is a living room and two bedrooms.
 */
export function startingRooms(
	roomCount: number | null,
	newId: () => string
): { id: string; kind: InspectionRoomKind; number: number | null; position: number }[] {
	const bedrooms =
		roomCount === null ? 1 : Math.min(MAX_BEDROOMS, Math.max(0, Math.floor(roomCount) - 1));
	const rooms: { kind: InspectionRoomKind; number: number | null }[] = [
		{ kind: 'hall', number: null },
		{ kind: 'kitchen', number: null },
		{ kind: 'bathroom', number: null },
		{ kind: 'living_room', number: null },
		...Array.from({ length: bedrooms }, (_, i) => ({
			kind: 'bedroom' as const,
			number: bedrooms > 1 ? i + 1 : null
		}))
	];
	return rooms.map((room, position) => ({ id: newId(), ...room, position }));
}

/** The start of a long text on one line, to name a fault by. */
export function shortText(text: string, max = 40): string {
	const line = text.replace(/\s+/g, ' ').trim();
	// By code point, so an emoji is never cut in half.
	const letters = [...line];
	return letters.length > max ? `${letters.slice(0, max).join('').trimEnd()}…` : line;
}

/** Rooms looked at and with faults, for the line above them. */
export function progress(rooms: readonly Pick<InspectionRoom, 'condition'>[]) {
	return {
		total: rooms.length,
		checked: rooms.filter((room) => room.condition !== null).length,
		faults: rooms.filter((room) => room.condition === 'faults').length
	};
}

/** The day of the suggested last look, and whether it has passed. */
export function lastLook(inspectedOn: string, today: string): { on: string; passed: boolean } {
	const on = new Date(Date.parse(`${inspectedOn}T00:00:00Z`) + LAST_LOOK_DAYS * 86_400_000)
		.toISOString()
		.slice(0, 10);
	return { on, passed: today > on };
}

// "portkoden", "dörrkod 1234", "door code", "kod: 4711". Saved all the same:
// the member is only warned, as a fault can be in the keypad itself.
const DOOR_CODE =
	/(port|dörr|entré)[ -]?kod|(door|entry|gate)[ -]?code|\bkod(en)?\s*(är|:|=)?\s*\d{3,}|\bcode\s*(is|:|=)?\s*\d{3,}/i;

export function mentionsDoorCode(text: string): boolean {
	return DOOR_CODE.test(text);
}

/** What a photo shows, as the photo queue names it: `room:<id>`, `fault:<id>` or null. */
export function photoItem(photo: { room_id: string | null; fault_id: string | null }) {
	if (photo.room_id) return `room:${photo.room_id}`;
	return photo.fault_id ? `fault:${photo.fault_id}` : null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function parsePhotoTarget(raw: unknown): {
	room_id: string | null;
	fault_id: string | null;
} {
	const [kind, id] = typeof raw === 'string' ? raw.split(':') : [];
	const valid = id !== undefined && UUID.test(id);
	return {
		room_id: valid && kind === 'room' ? id : null,
		fault_id: valid && kind === 'fault' ? id : null
	};
}

/** When a photo was taken, as the phone said; null when it said nothing usable. */
export function parseTakenAt(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const at = Date.parse(raw);
	return Number.isNaN(at) || at < Date.parse('2020-01-01') ? null : new Date(at).toISOString();
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export type RoomFields = {
	/** Only on a room a member adds. */
	kind?: InspectionRoomKind;
	position?: number;
	name?: string | null;
	condition?: Condition | null;
	note?: string | null;
};

/** One change as the page posts it. */
export type InspectionChange =
	| ({ type: 'room'; id: string; was?: string } & RoomFields)
	| { type: 'remove_room'; id: string }
	| ({ type: 'details' } & Partial<InspectionDetails>)
	| { type: 'fault'; id: string; room_id: string | null; body: string; found_on: string }
	| { type: 'remove_fault'; id: string };

export type ParsedChange =
	{ ok: true; change: InspectionChange } | { ok: false; problem: InspectionProblem };

export function isDay(value: unknown): value is string {
	if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const isText = (value: unknown): value is string | null =>
	value === null || typeof value === 'string';

/** Checks a posted change. Empty text clears a field; the database checks the same. */
export function parseInspectionChange(raw: unknown): ParsedChange {
	const invalid: ParsedChange = { ok: false, problem: 'invalid' };
	if (typeof raw !== 'object' || raw === null) return invalid;
	const input = raw as Record<string, unknown>;
	const { type, id } = input;
	const problemIn = (text: string | null | undefined, max: number) => textProblem(text ?? '', max);
	const clean = (text: string | null | undefined) => text?.trim() || null;

	if (type === 'details') {
		const change: Extract<InspectionChange, { type: 'details' }> = { type: 'details' };
		if (input.inspected_on !== undefined) {
			if (!isDay(input.inspected_on)) return invalid;
			change.inspected_on = input.inspected_on;
		}
		for (const field of DETAIL_TEXTS) {
			const value = input[field];
			if (value === undefined) continue;
			if (!isText(value)) return invalid;
			const problem = problemIn(value, MAX_READING);
			if (problem) return { ok: false, problem };
			change[field] = clean(value);
		}
		for (const field of DETAIL_COUNTS) {
			const value = input[field];
			if (value === undefined) continue;
			if (
				value !== null &&
				!(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_COUNT)
			)
				return invalid;
			change[field] = value as number | null;
		}
		return { ok: true, change };
	}

	if (typeof id !== 'string' || !UUID.test(id)) return invalid;
	if (type === 'remove_room' || type === 'remove_fault') return { ok: true, change: { type, id } };

	if (type === 'fault') {
		const { room_id, body, found_on } = input;
		if (typeof body !== 'string' || !body.trim() || !isDay(found_on)) return invalid;
		if (room_id !== null && (typeof room_id !== 'string' || !UUID.test(room_id))) return invalid;
		const problem = problemIn(body, MAX_FAULT);
		if (problem) return { ok: false, problem };
		return { ok: true, change: { type, id, room_id, body: body.trim(), found_on } };
	}

	if (type !== 'room') return invalid;
	const { kind, position, name, condition, note, was } = input;
	if (kind !== undefined && !ROOM_KINDS.includes(kind as InspectionRoomKind)) return invalid;
	if (
		position !== undefined &&
		!(Number.isInteger(position) && (position as number) >= 0 && (position as number) <= 999)
	)
		return invalid;
	if (condition !== undefined && condition !== null && !CONDITIONS.includes(condition as Condition))
		return invalid;
	if ((name !== undefined && !isText(name)) || (note !== undefined && !isText(note)))
		return invalid;
	if (was !== undefined && typeof was !== 'string') return invalid;
	if (kind === 'other' && !clean(name)) return invalid;
	const problem = problemIn(name, MAX_ROOM_NAME) ?? problemIn(note, MAX_ROOM_NOTE);
	if (problem) return { ok: false, problem };
	return {
		ok: true,
		change: {
			type,
			id,
			...(kind === undefined ? {} : { kind: kind as InspectionRoomKind }),
			...(position === undefined ? {} : { position: position as number }),
			...(name === undefined ? {} : { name: clean(name) }),
			...(condition === undefined ? {} : { condition: condition as Condition | null }),
			...(note === undefined ? {} : { note: clean(note) }),
			...(was === undefined ? {} : { was: was.trim() })
		}
	};
}

// ---------------------------------------------------------------------------
// Changes not saved yet
// ---------------------------------------------------------------------------

/** The other member's note on a room, saved while this member wrote theirs. */
export type OtherNote = { note: string; by: string | null };

export type PendingRoom = RoomFields & {
	/** The saved note this member saw when writing theirs. */
	was?: string;
	remove?: true;
	problem?: InspectionProblem;
	/** Waits for the member to say what happens to the other's note. */
	theirs?: OtherNote;
};

export type PendingFault = {
	room_id?: string | null;
	body?: string;
	found_on?: string;
	remove?: true;
	problem?: InspectionProblem;
};

/** A count is what was typed until it is sent: "two" is shown as it is. */
export type PendingDetails = {
	inspected_on?: string;
	electricity?: string;
	water?: string;
	heating?: string;
	keys?: string;
	tags?: string;
};

export type Pending = {
	rooms: Record<string, PendingRoom>;
	details: PendingDetails;
	faults: Record<string, PendingFault>;
};

export const nothingPending = (): Pending => ({ rooms: {}, details: {}, faults: {} });

export function pendingCount(pending: Pending): number {
	return (
		Object.keys(pending.rooms).length +
		Object.keys(pending.details).length +
		Object.keys(pending.faults).length
	);
}

/** A typed meter reading or count as it can be saved, or why it cannot. */
export function detailValue(
	field: DetailField,
	typed: string
): { value: string | number | null } | { problem: InspectionProblem } {
	const text = typed.trim();
	if (field === 'inspected_on') return isDay(text) ? { value: text } : { problem: 'invalid' };
	if (field === 'keys' || field === 'tags') {
		if (!text) return { value: null };
		return /^\d{1,2}$/.test(text) ? { value: Number(text) } : { problem: 'invalid' };
	}
	const problem = textProblem(text, MAX_READING);
	return problem ? { problem } : { value: text || null };
}

/** A room as the page shows it: the saved row with the member's unsaved changes over it. */
export type ShownRoom = {
	id: string;
	kind: InspectionRoomKind;
	number: number | null;
	name: string | null;
	position: number;
	condition: Condition | null;
	note: string;
	unsaved: boolean;
	problem: InspectionProblem | null;
	theirs: OtherNote | null;
	updatedBy: string | null;
	updatedAt: string | null;
};

export function shownRooms(rows: readonly InspectionRoom[], pending: Pending): ShownRoom[] {
	const saved = new Map(rows.map((row) => [row.id, row]));
	const ids = [...saved.keys(), ...Object.keys(pending.rooms).filter((id) => !saved.has(id))];
	return ids
		.flatMap((id): ShownRoom[] => {
			const row = saved.get(id);
			const change = pending.rooms[id];
			if (change?.remove) return [];
			// A change to a room that is gone adds no room.
			if (!row && !change?.kind) return [];
			return [
				{
					id,
					kind: row?.kind ?? change.kind!,
					number: row?.number ?? null,
					name: change?.name !== undefined ? change.name : (row?.name ?? null),
					position: row?.position ?? change?.position ?? 0,
					condition: change?.condition !== undefined ? change.condition : (row?.condition ?? null),
					note: change?.note !== undefined ? (change.note ?? '') : (row?.note ?? ''),
					unsaved: change !== undefined,
					problem: change?.problem ?? null,
					theirs: change?.theirs ?? null,
					updatedBy: row?.updated_by ?? null,
					updatedAt: row?.updated_at ?? null
				}
			];
		})
		.sort((a, b) => a.position - b.position);
}

/** The position a room added now gets: after the last one. */
export function nextPosition(rooms: readonly { position: number }[]): number {
	return Math.min(999, Math.max(-1, ...rooms.map((room) => room.position)) + 1);
}

/** Faults by the day they were found, the unsaved ones among them. */
export function shownFaults(
	rows: readonly InspectionFault[],
	pending: Pending
): (InspectionFault & { unsaved: boolean; problem: InspectionProblem | null })[] {
	const saved = rows
		.filter((row) => !pending.faults[row.id])
		.map((row) => ({ ...row, unsaved: false, problem: null }));
	const waiting = Object.entries(pending.faults).flatMap(([id, change]) =>
		change.remove || !change.body
			? []
			: [
					{
						id,
						room_id: change.room_id ?? null,
						body: change.body,
						found_on: change.found_on ?? '',
						created_by: null,
						created_at: '',
						unsaved: true,
						problem: change.problem ?? null
					}
				]
	);
	return [...saved, ...waiting].sort((a, b) => a.found_on.localeCompare(b.found_on));
}

// ---------------------------------------------------------------------------
// Kept on the device until saved
// ---------------------------------------------------------------------------

const KEPT_PREFIX = 'flyttapp:inspection:';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;

/** Per member as well as per listing: two members may share a device. */
export function keptInspectionKey(userId: string, listingId: string): string {
	return `${KEPT_PREFIX}${userId}:${listingId}`;
}

export function keepInspection(pending: Pending, now: number): string {
	return JSON.stringify({ at: now, ...pending });
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** What was kept, or null when there is nothing, it is too old or it does not fit any more. */
export function parseKeptInspection(raw: string | null, now: number): Pending | null {
	if (!raw) return null;
	let kept: unknown;
	try {
		kept = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isObject(kept) || typeof kept.at !== 'number' || now - kept.at >= KEPT_MS) return null;
	const { rooms, details, faults } = kept;
	if (!isObject(rooms) || !isObject(details) || !isObject(faults)) return null;
	// The server checks every change again, so shape is enough here.
	return {
		rooms: Object.fromEntries(Object.entries(rooms).filter(([, v]) => isObject(v))),
		details: Object.fromEntries(Object.entries(details).filter(([, v]) => typeof v === 'string')),
		faults: Object.fromEntries(Object.entries(faults).filter(([, v]) => isObject(v)))
	} as Pending;
}

/** Whether this device holds changes the server does not have. */
export function hasKeptInspection(
	storage: Pick<Storage, 'getItem'>,
	userId: string,
	listingId: string,
	now = Date.now()
): boolean {
	const kept = parseKeptInspection(storage.getItem(keptInspectionKey(userId, listingId)), now);
	return kept !== null && pendingCount(kept) > 0;
}

/** Removes what is kept on this device: what is too old, or everything when a member signs out. */
export function dropKeptInspections(storage: Store, which: 'old' | 'all', now = Date.now()): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(KEPT_PREFIX)) continue;
		if (which === 'all' || !parseKeptInspection(storage.getItem(key), now)) storage.removeItem(key);
	}
}
