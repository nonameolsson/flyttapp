import { addressUrl, partStay, staySays } from '#lib/invite.ts';
import type { Contact } from '#lib/move-calls.ts';
import { addDays } from '#lib/move-plan.ts';
import { daysBetween } from '#lib/queues.ts';
import type {
	Language,
	Listing,
	MovePartFields,
	MovePartPlace,
	MoveStay,
	MoveTaskRow,
	PartForecast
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
	MovePartPlace & {
		id: string;
		from?: string | null;
		to?: string | null;
		coming: Comer[];
		/** Not there in a copy kept before there was one. */
		forecast?: PartForecast | null;
		/** What friends do in it. Not there in a copy kept before there were jobs, or when it could not be read. */
		jobs?: DayJob[];
	};
/** A job in a part, with the names of those who come and do it. */
export type DayJob = { id: string; name: string; needed: number; who: string[] };
export type Comer = {
	id: string;
	name: string;
	stay: MoveStay | null;
	/** When a member ticked that they have come: not ticked is never "missing". */
	here_at: string | null;
	/** "09:15:00" when they have said that they are late. */
	late_to: string | null;
};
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
	/** The link to where the van is, for the friends. */
	van: string | null;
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

/** What a part needs to have a place among the times. */
type PartTime = Pick<DayPart, 'id' | 'kind' | 'name' | 'day' | 'starts_at' | 'ends_at'>;

export type Entry<P extends PartTime = DayPart> = {
	id: string;
	day: string;
	/** "09:00", or null for any time of the day. */
	from: string | null;
	to: string | null;
} & ({ part: P; task?: undefined } | { task: DayTask; part?: undefined });

const clock = (time: string | null) => time?.slice(0, 5) ?? null;

/** What happens on the days of the move, by time; what has no time comes last. */
export function dayEntries<P extends PartTime = DayPart>({
	moveOn,
	tasks,
	parts
}: Pick<DayState, 'moveOn' | 'tasks'> & { parts: readonly P[] }): {
	day: string;
	entries: Entry<P>[];
}[] {
	const { first, last } = daySpan(moveOn, parts);
	const within = (day: string | null): day is string => !!day && day >= first && day <= last;
	const unsorted: Entry<P>[] = [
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

/** Whether an entry is over: its end has passed, or the next part has begun when it has none. */
export function isOver(
	entry: Entry<PartTime>,
	all: readonly Entry<PartTime>[],
	today: string,
	time: string
): boolean {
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

export type Next<P extends PartTime = DayPart> = {
	entry: Entry<P>;
	/** It is on, it is still to come, or its time went by and nobody ticked it. */
	state: 'now' | 'next' | 'late';
};

/** A task is what goes on for so long; after that it was done without a tick, or forgotten. */
const NOW_MINUTES = 60;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/**
 * What is next, in large on the page: what began last, then what begins next,
 * then a task whose time went by, and last one for any time of the day. So the
 * clock leads, as nobody has a hand free to tick. `going` is a part that goes on
 * meanwhile, `then` what follows, and `missed` a task that was never ticked.
 */
export function nextUp<P extends PartTime = DayPart>(
	days: readonly { entries: readonly Entry<P>[] }[],
	today: string,
	time: string
): {
	next: Next<P> | null;
	going: Entry<P> | null;
	then: Entry<P> | null;
	missed: Entry<P> | null;
} {
	const all = days.flatMap(({ entries }) => entries);
	const open = all.filter((entry) =>
		entry.task ? !entry.task.done_at : !isOver(entry, all, today, time)
	);
	const begun = open.filter(
		({ day, from }) => from && (day < today || (day === today && from <= time))
	);
	const on = begun.filter(
		({ task, day, from }) =>
			!task || (day === today && minutes(time) - minutes(from!) < NOW_MINUTES)
	);
	const last = on.at(-1);
	// At the same time the task comes first: the keys before what they are needed for.
	const now = on.find(({ task, from }) => task && from === last?.from) ?? last;
	const ahead = open.find(
		({ day, from }) => from && (day > today || (day === today && from > time))
	);
	const late = begun.findLast(({ task, id }) => task && id !== now?.id);
	const anyTime = open.find(({ task, day, from }) => task && !from && day <= today);
	const next: Next<P> | null = now
		? { entry: now, state: 'now' }
		: ahead
			? { entry: ahead, state: 'next' }
			: late
				? { entry: late, state: 'late' }
				: anyTime
					? { entry: anyTime, state: 'next' }
					: null;
	return {
		next,
		going: on.findLast(({ part, id }) => part && id !== next?.entry.id) ?? null,
		then: now ? (ahead ?? null) : null,
		missed: next?.state !== 'late' ? (late ?? null) : null
	};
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

// ---------------------------------------------------------------------------
// Who is here
// ---------------------------------------------------------------------------

/** When they come, when that is later than the part starts or not for all of it. */
export function comes(
	part: DayPart,
	{ stay, here_at, late_to }: Comer
): { late: string | null; stay: MoveStay | null } {
	return { late: here_at ? null : clock(late_to), stay: partStay(part, stay) };
}

/** "Kim", "Bo (till 15:00)", "Lo (kommer 09:15)": `late` words the last. */
export function comerSays(
	part: DayPart,
	one: Comer,
	locale: Language,
	late: (time: string) => string
): string {
	const is = comes(part, one);
	const says = [is.stay && staySays(is.stay, locale), is.late && late(is.late)].filter(Boolean);
	return says.length > 0 ? `${one.name} (${says.join(', ')})` : one.name;
}

/** People come early: they are ticked from this long before a part. */
const EARLY_MINUTES = 60;

/**
 * The parts whose people are ticked on the card for now: today's that are on or begin within
 * an hour, else the next. The card's own part comes first.
 */
export function crewNow<P extends PartTime = DayPart>(
	days: readonly { entries: readonly Entry<P>[] }[],
	{ next, going, then }: ReturnType<typeof nextUp<P>>,
	today: string,
	time: string
): P[] {
	const all = days.flatMap(({ entries }) => entries).filter(({ day }) => day === today);
	const on = all.filter(
		(entry) =>
			entry.part &&
			entry.from &&
			!isOver(entry, all, today, time) &&
			minutes(entry.from) - minutes(time) <= EARLY_MINUTES
	);
	const found = (on.length > 0 ? on : [next?.entry, going, then]).flatMap((entry) =>
		entry?.part && entry.day === today ? [entry.part] : []
	);
	const own = next?.entry.part;
	return own && found.includes(own)
		? [own, ...found.filter((part) => part !== own)]
		: found.slice(0, on.length || 1);
}

/** Who has come to another part of the day, for a part where they are not ticked yet. */
export const hereEarlier = (parts: readonly DayPart[], part: DayPart, one: Comer): boolean =>
	!one.here_at &&
	parts.some(
		({ id, day, coming }) =>
			id !== part.id &&
			day === part.day &&
			coming.some((other) => other.id === one.id && other.here_at)
	);

/** Whether friends see the van's link today, as the database decides it, and if not why. */
export function vanSeen(
	parts: readonly DayPart[],
	today: string,
	addressesShow: boolean
): 'shown' | 'hidden' | 'nobody' | 'no_street' {
	if (!addressesShow) return 'hidden';
	const now = parts.filter(({ day, coming }) => day === today && coming.length > 0);
	if (now.length === 0) return 'nobody';
	// The trip has the addresses of both homes.
	const homes = now.some(({ kind }) => kind === 'trip')
		? [...now, ...parts.filter(({ kind }) => kind === 'out' || kind === 'in')]
		: now;
	return homes.some(({ street }) => street) ? 'shown' : 'no_street';
}

/**
 * The Google Maps link in what was pasted, which may have words around it as when a
 * phone shares it. Null for any other site; the database has the same rule.
 */
export function mapsLink(text: string): string | null {
	const found = /(?:https:\/\/|(?<![\w.@/-])(?=(?:maps|goo|www|google)\.))\S+/.exec(text)?.[0];
	const link = found?.replace(/^(?!https:)/, 'https://').replace(/[.,)>\]]+$/, '');
	return link &&
		link.length <= 500 &&
		/^https:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.google\.com\/|(www\.)?google\.(com|se)\/maps[/?])./.test(
			link
		)
		? link
		: null;
}

/** A tick's place among those that wait: a task's id, or whose and for which part. */
export const hereKey = (helper: string, part: string) => `${helper}:${part}`;

// ---------------------------------------------------------------------------
// Prepared in advance
// ---------------------------------------------------------------------------

/** What is still to be written before the day, in the order it is asked for. */
export type ToPrepare = 'handover' | 'out' | 'street' | 'address' | 'contact';

export function leftToPrepare(
	{ tasks, parts, newAddress, contacts }: DayState,
	adAddress: string | null
): ToPrepare[] {
	const handover = tasks.find(({ kind }) => kind === 'handover');
	const out = parts.find(({ kind }) => kind === 'out');
	const [, home] = dayAddresses({ newAddress, parts }, adAddress);
	const left: ToPrepare[] = [];
	if (!handover || (!handover.at_time && !handover.done_at)) left.push('handover');
	if (!out?.starts_at) left.push('out');
	else if (!out.street) left.push('street');
	if (!home.text) left.push('address');
	// The one they get the keys from, so first when that is known.
	if (handover && contacts.length === 0) left.push('contact');
	return left;
}

// ---------------------------------------------------------------------------
// Ticks that wait for a connection
// ---------------------------------------------------------------------------

export type Tick = { done: boolean; at: string };
export type PendingTicks = Record<string, Tick>;

const ticked = { done: z.boolean(), at: z.iso.datetime() };
const tickSchema = z.union([
	z.strictObject({ task: z.uuid(), ...ticked }),
	z.strictObject({ helper: z.uuid(), part: z.uuid(), ...ticked })
]);
export type TickChange = z.infer<typeof tickSchema>;

/** What the page sends: a task or a friend who comes, whether it is ticked, and never anything else. */
export function tickBody(key: string, { done, at }: Tick): TickChange {
	const [id, part] = key.split(':');
	return part ? { helper: id, part, done, at } : { task: id, done, at };
}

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

/** The parts with the ticks of who is here that are not sent yet. */
export function withHere<T extends Pick<DayPart, 'id' | 'coming'>>(
	parts: readonly T[],
	pending: PendingTicks
): T[] {
	if (!Object.keys(pending).some((key) => key.includes(':'))) return [...parts];
	return parts.map((part) => ({
		...part,
		coming: part.coming.map((one) => {
			const tick = pending[hereKey(one.id, part.id)];
			if (!tick || tick.done === !!one.here_at) return one;
			return { ...one, here_at: tick.done ? tick.at : null };
		})
	}));
}

// ---------------------------------------------------------------------------
// Kept on the phone
// ---------------------------------------------------------------------------

/** How long after the last day of the move the phone keeps it. */
export const KEPT_DAYS = 3;
/** Changes with the shape of the copy, so that an older one is never shown. */
const COPY_VERSION = 2;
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
