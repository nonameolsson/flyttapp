import { addressUrl, partStay } from '#lib/invite.ts';
import type { Contact } from '#lib/move-calls.ts';
import { addDays } from '#lib/move-plan.ts';
import { daysBetween } from '#lib/queues.ts';
import type {
	Listing,
	MovePartFields,
	MovePartPlace,
	MoveStay,
	MoveTaskRow
} from '#lib/supabase/database.types.ts';
import { z } from 'zod';
import type { BoxCounts } from './moving-stage.ts';

/**
 * Moving day on one screen (spec 7.19, issue #360): what happens when, what is
 * next, what is left to prepare, and what the phone keeps so that the page opens
 * without reception. Pure, so it can be tested; the page reads the storage.
 */

export type DayTask = Pick<
	MoveTaskRow,
	| 'id'
	| 'kind'
	| 'title'
	| 'due_on'
	| 'at_time'
	| 'assignee_id'
	| 'home_of'
	| 'note'
	| 'done_at'
	| 'contact_id'
>;
/** A part of the move, as it is written in the invite to friends, with who comes to it. */
export type DayPart = MovePartFields &
	MovePartPlace & { id: string; from?: string | null; to?: string | null; coming: Comer[] };
export type Comer = { name: string; stay: MoveStay | null };
export type DayContact = Contact & {
	/** What they are to be called about, when they have no role. */
	about: Pick<MoveTaskRow, 'kind' | 'title' | 'home_of'>;
};

/** What the page follows on the server. */
export type DayState = {
	moveOn: string;
	/** In full, as the household writes it. */
	newAddress: string | null;
	tasks: DayTask[];
	parts: DayPart[];
	contacts: DayContact[];
	boxes: BoxCounts | null;
	inspection: { checked: number; total: number } | null;
	/** The furniture stands on a drawing that can be printed. */
	print: boolean;
};

/** All that the page needs, also from the phone. */
export type DayCopy = {
	listing: Pick<Listing, 'id' | 'title' | 'address' | 'type'>;
	day: DayState;
	timeZone: string;
	/** Names by id. */
	members: Record<string, string>;
	userId: string;
};

// ---------------------------------------------------------------------------
// The day
// ---------------------------------------------------------------------------

/** A part further from the day they move in than this is no part of the day. */
const NEAR_DAYS = 3;

/** The days things are carried: the move-in day, and moving out or in close to it. */
export function daySpan(
	moveOn: string,
	parts: readonly Pick<MovePartFields, 'kind' | 'day'>[]
): { first: string; last: string } {
	const days = [
		moveOn,
		...parts
			.filter(({ kind }) => kind === 'out' || kind === 'trip' || kind === 'in')
			.map(({ day }) => day)
			.filter((day) => Math.abs(daysBetween(moveOn, day)) <= NEAR_DAYS)
	].sort();
	return { first: days[0], last: days.at(-1)! };
}

export type Entry = {
	id: string;
	day: string;
	/** "09:00", or null for any time of the day. */
	from: string | null;
	to: string | null;
} & ({ part: DayPart; task?: undefined } | { task: DayTask; part?: undefined });

const clock = (time: string | null) => time?.slice(0, 5) ?? null;

/** What happens on the days of the move, by time; what has no time comes last. */
export function dayEntries({
	moveOn,
	tasks,
	parts
}: Pick<DayState, 'moveOn' | 'tasks' | 'parts'>): { day: string; entries: Entry[] }[] {
	const { first, last } = daySpan(moveOn, parts);
	const within = (day: string | null): day is string => !!day && day >= first && day <= last;
	const unsorted: Entry[] = [
		...parts
			.filter(({ day }) => within(day))
			.map((part) => ({
				id: part.id,
				day: part.day,
				from: clock(part.starts_at),
				to: clock(part.ends_at),
				part
			})),
		...tasks.flatMap((task) =>
			within(task.due_on)
				? [{ id: task.id, day: task.due_on, from: clock(task.at_time), to: null, task }]
				: []
		)
	];
	const all = unsorted.sort(
		(a, b) =>
			a.day.localeCompare(b.day) ||
			(a.from ?? '99').localeCompare(b.from ?? '99') ||
			// To fetch the keys comes before what they are needed for.
			Number(!a.task) - Number(!b.task)
	);
	return [...new Set(all.map(({ day }) => day))].map((day) => ({
		day,
		entries: all.filter((entry) => entry.day === day)
	}));
}

/** Whether a part is over: its end has passed, or the next part has begun when it has none. */
function isOver(entry: Entry, all: readonly Entry[], today: string, time: string): boolean {
	if (entry.day !== today) return entry.day < today;
	if (!entry.from) return false;
	if (entry.to) return entry.to <= time;
	return all.some(
		(other) =>
			other.part &&
			other.day === today &&
			other.from &&
			other.from > entry.from! &&
			other.from <= time
	);
}

export type Next = {
	entry: Entry;
	/** Its time has come. */
	due: boolean;
};

/**
 * What is next, in large on the page: a task whose time has come, then what
 * begins next, then what goes on, and last a task for any time of the day.
 * `going` is the part that goes on meanwhile.
 */
export function nextUp(
	days: readonly { entries: readonly Entry[] }[],
	today: string,
	time: string
): { next: Next | null; going: Entry | null } {
	const all = days.flatMap(({ entries }) => entries);
	const open = all.filter((entry) =>
		entry.task ? !entry.task.done_at : !isOver(entry, all, today, time)
	);
	const begun = ({ day, from }: Entry) => day < today || (day === today && !!from && from <= time);
	const going = open.filter((entry) => entry.part && begun(entry)).at(-1) ?? null;
	const due = open.find((entry) => entry.task && entry.from && begun(entry));
	if (due) return { next: { entry: due, due: true }, going };
	const ahead = open.find((entry) => entry.from && !begun(entry));
	if (ahead) return { next: { entry: ahead, due: false }, going };
	if (going) return { next: { entry: going, due: true }, going: null };
	const left = open.find((entry) => entry.task && entry.day <= today);
	return { next: left ? { entry: left, due: false } : null, going: null };
}

// ---------------------------------------------------------------------------
// Where
// ---------------------------------------------------------------------------

export type DayAddress = {
	home: 'old' | 'new';
	/** As it is written; null when nobody has. */
	text: string | null;
	floor: number | null;
	lift: boolean | null;
	parking: string | null;
	mapUrl: string | null;
};

/** The two homes: the address as the household wrote it, or as the ad or the invite has it. */
export function dayAddresses(
	{ newAddress, parts }: Pick<DayState, 'newAddress' | 'parts'>,
	adAddress: string | null
): [old: DayAddress, new: DayAddress] {
	const at = (kinds: readonly string[]) =>
		parts.find(({ kind, street }) => kinds.includes(kind) && street) ??
		parts.find(({ kind }) => kinds.includes(kind));
	const written = (part: DayPart | undefined) =>
		part?.street ? [part.street, part.town].filter(Boolean).join(', ') : null;
	const home = (
		name: DayAddress['home'],
		part: DayPart | undefined,
		text: string | null
	): DayAddress => ({
		home: name,
		text,
		floor: part?.floor ?? null,
		lift: part?.lift ?? null,
		parking: part?.parking ?? null,
		mapUrl: text ? addressUrl({ street: text.replace(/\s*\n\s*/g, ', '), town: null }) : null
	});
	const out = at(['out', 'clean']);
	const into = at(['in']);
	return [
		home('old', out, written(out)),
		home('new', into, newAddress ?? written(into) ?? adAddress)
	];
}

/** "Kim", "Bo (till 15:00)": only the part of the time that is not all of it. */
export const stayOf = (part: DayPart, { stay }: Comer) => partStay(part, stay);

// ---------------------------------------------------------------------------
// Prepared in advance
// ---------------------------------------------------------------------------

/** What is still to be written before the day, in the order it is asked for. */
export type ToPrepare = 'handover' | 'out' | 'address' | 'contact';

export function leftToPrepare(
	{ tasks, parts, newAddress, contacts }: DayState,
	adAddress: string | null
): ToPrepare[] {
	const handover = tasks.find(({ kind }) => kind === 'handover');
	const out = parts.find(({ kind }) => kind === 'out');
	const [, home] = dayAddresses({ newAddress, parts }, adAddress);
	const left: ToPrepare[] = [];
	if (!handover || (!handover.at_time && !handover.done_at)) left.push('handover');
	if (!out?.starts_at || !out.street) left.push('out');
	if (!home.text) left.push('address');
	if (contacts.length === 0) left.push('contact');
	return left;
}

// ---------------------------------------------------------------------------
// Ticks that wait for a connection
// ---------------------------------------------------------------------------

export type Tick = { done: boolean; at: string };
export type PendingTicks = Record<string, Tick>;

const tickSchema = z.strictObject({
	task: z.uuid(),
	done: z.boolean(),
	at: z.iso.datetime()
});
export type TickChange = z.infer<typeof tickSchema>;

/** What the page sends: a task and whether it is done, and never anything else. */
export const tickBody = (task: string, { done, at }: Tick): TickChange => ({ task, done, at });

export function parseTick(body: unknown): TickChange | null {
	return tickSchema.safeParse(body).data ?? null;
}

const MAX_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

/** When it was ticked, by the phone's clock unless that cannot be right. */
export function tickedAt(at: string, now: number): string {
	const ms = Date.parse(at);
	return new Date(ms > now || now - ms > MAX_WAIT_MS ? now : ms).toISOString();
}

/** The tasks with the ticks that are not sent yet. */
export function withTicks<T extends Pick<DayTask, 'id' | 'done_at'>>(
	tasks: readonly T[],
	pending: PendingTicks
): T[] {
	return tasks.map((task) => {
		const tick = pending[task.id];
		if (!tick || tick.done === !!task.done_at) return task;
		return { ...task, done_at: tick.done ? tick.at : null };
	});
}

// ---------------------------------------------------------------------------
// Kept on the phone
// ---------------------------------------------------------------------------

/** How long after the last day of the move the phone keeps it. */
export const KEPT_DAYS = 3;
/** Changes with the shape of the copy, so that an older one is never shown. */
const COPY_VERSION = 1;
const COPY_PREFIX = 'flyttapp:day-copy:';
const OWN_PREFIX = 'flyttapp:day-own:';
const TICKS_PREFIX = 'flyttapp:day-ticks:';

type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;
type Readable = Pick<Storage, 'length' | 'key' | 'getItem'>;

const keyed = (prefix: string) => (userId: string, listingId: string) =>
	`${prefix}${userId}:${listingId}`;
export const dayCopyKey = keyed(COPY_PREFIX);
export const dayOwnKey = keyed(OWN_PREFIX);
export const dayTicksKey = keyed(TICKS_PREFIX);

/** The home whose moving day is at this address. */
export const dayAt = (pathname: string): string | null =>
	/^\/listings\/([^/]+)\/move\/day\/?$/.exec(pathname)?.[1] ?? null;

/** The last day that the phone keeps anything about it. */
export const keptThrough = ({ moveOn, parts }: Pick<DayState, 'moveOn' | 'parts'>) =>
	addDays(daySpan(moveOn, parts).last, KEPT_DAYS);

/** Fields by name, so that nothing else the page holds follows along. */
export function keepDayCopy(
	{ listing, day, timeZone, members, userId }: DayCopy,
	now: number
): string {
	return JSON.stringify({
		v: COPY_VERSION,
		at: now,
		until: keptThrough(day),
		listing: { id: listing.id, title: listing.title, address: listing.address, type: listing.type },
		day,
		timeZone,
		userId,
		// A member without a name is shown by email, which is not needed here.
		members: Object.fromEntries(Object.entries(members).filter(([, name]) => !name.includes('@')))
	});
}

/** The newest copy on this phone, of this home's moving day or of any home's. */
export function dayCopy(
	storage: Readable,
	listingId: string | null,
	today: string
): { at: number; copy: DayCopy } | null {
	let newest: { at: number; copy: DayCopy } | null = null;
	for (let i = 0; i < storage.length; i += 1) {
		const key = storage.key(i);
		if (!key?.startsWith(COPY_PREFIX) || (listingId && !key.endsWith(`:${listingId}`))) continue;
		try {
			const { v, at, until, ...copy } = JSON.parse(storage.getItem(key) ?? '') as DayCopy & {
				v: number;
				at: number;
				until: string;
			};
			if (v !== COPY_VERSION || !(until >= today) || (newest && newest.at >= at)) continue;
			newest = { at, copy };
		} catch {
			// Cut short or changed by hand: as if there were none.
		}
	}
	return newest;
}

/** What is only ever on this phone: the door codes, and what was looked through before leaving. */
export type DayOwn = { codes: { old: string; new: string }; looked: string[] };
export const MAX_CODE = 60;
/** Where things are forgotten in the old home. */
export const LOOK_THROUGH = ['cellar', 'attic', 'balcony', 'cabinet', 'meters', 'keys'] as const;

const ownSchema = z.object({
	codes: z.object({ old: z.string().max(MAX_CODE), new: z.string().max(MAX_CODE) }),
	looked: z.array(z.string())
});

/** Null when there is nothing to keep. */
export function keepDayOwn(own: DayOwn, until: string): string | null {
	if (!own.codes.old && !own.codes.new && own.looked.length === 0) return null;
	return JSON.stringify({ until, codes: own.codes, looked: own.looked });
}

export function parseDayOwn(raw: string | null): DayOwn {
	try {
		const kept = ownSchema.safeParse(JSON.parse(raw ?? 'null'));
		if (kept.success) return kept.data;
	} catch {
		// Cut short or changed by hand: as if there were none.
	}
	return { codes: { old: '', new: '' }, looked: [] };
}

export const keepTicks = (ticks: PendingTicks, until: string): string | null =>
	Object.keys(ticks).length > 0 ? JSON.stringify({ until, ticks }) : null;

const ticksSchema = z.object({
	ticks: z.record(z.string(), z.object({ done: z.boolean(), at: z.iso.datetime() }))
});
export function parseTicks(raw: string | null): PendingTicks {
	try {
		return ticksSchema.safeParse(JSON.parse(raw ?? 'null')).data?.ticks ?? {};
	} catch {
		return {};
	}
}

/**
 * Removes what this phone keeps: what is past its last day (`old`), also the
 * copy whoever signs in may not be the one to see (`signin`), or all of it.
 */
export function dropKeptDays(storage: Store, which: 'old' | 'signin' | 'all', today: string): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key || ![COPY_PREFIX, OWN_PREFIX, TICKS_PREFIX].some((prefix) => key.startsWith(prefix)))
			continue;
		const until = /"until":"(\d{4}-\d\d-\d\d)"/.exec(storage.getItem(key) ?? '')?.[1];
		if (
			which === 'all' ||
			(which === 'signin' && key.startsWith(COPY_PREFIX)) ||
			!until ||
			until < today
		)
			storage.removeItem(key);
	}
}
