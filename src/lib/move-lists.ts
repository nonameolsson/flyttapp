import { textProblem } from '#lib/viewing.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The shared lists for a move (issue #394, spec 7.19): what to buy, and what to
 * sell, give away or throw out. Things have no dates, so they are not tasks of
 * the moving plan. The third list is who needs the new address (issue #395): whose
 * it is, as with two employers, is who tells them (`assignee_id`).
 */

type Row = Database['public']['Tables']['move_item']['Row'];
export type MoveItem = Omit<Row, 'plan_id' | 'household_id'> & {
	/** The friend who brings it (issue #455). */
	bringer: { name: string } | null;
	/** The size of the piece of furniture it is about (issue #358), for the ad. */
	furniture: { width_cm: number; depth_cm: number } | null;
};

export const LISTS = ['buy', 'part', 'tell'] as const;
export type ListName = (typeof LISTS)[number];
export const isList = (value: unknown): value is ListName => LISTS.includes(value as ListName);

/** When a thing to buy is needed, in the order of the list. */
export const NEEDED = ['before', 'first_night', 'later'] as const;
export type Needed = (typeof NEEDED)[number];
/** What becomes of a thing that does not come along. */
export const HOWS = ['sell', 'give', 'throw'] as const;
export type How = (typeof HOWS)[number];

/** As the database has them. */
export const MAX_ITEMS = 200;
export const MAX_NAME = 80;
export const MAX_ROOM = 60;
export const MAX_NOTE = 500;
export const MAX_LINK = 500;
export const MAX_QUANTITY = 999;
export const MAX_PRICE = 1_000_000;

/** What a member can write about a thing, besides its name. */
export type ItemDetails = {
	quantity?: number | null;
	price?: number | null;
	sold_for?: number | null;
	link?: string | null;
	room?: string | null;
	needed?: Needed | null;
	how?: How | null;
	assignee_id?: string | null;
	note?: string | null;
	/** Friends who help are asked whether they can bring it. */
	from_friends?: boolean;
};

/** One change to one thing, which carries only what the member changed. */
export type ItemChange = ItemDetails & {
	id: string;
	/** Only for a new thing. */
	list?: ListName;
	name?: string;
	/** Ticked at this time, or taken back; `was` is the tick the member saw. */
	tick?: { at: string | null; was?: string };
	remove?: true;
};

export type ItemProblem = 'invalid' | 'personnummer' | 'full';
type Parsed = { ok: true; change: ItemChange } | { ok: false; problem: ItemProblem };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isTime = (value: unknown): value is string =>
	typeof value === 'string' && /^\d{4}-[\dT:.+Z-]{6,32}$/.test(value) && !isNaN(Date.parse(value));
const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** An address as people paste it, "www.example.com/sofa" too; null when it is none. */
export function webAddress(raw: string): string | null {
	const text = raw.trim();
	const full = /^https?:\/\//i.test(text) ? text : `https://${text}`;
	if (/\s/.test(text) || full.length > MAX_LINK) return null;
	try {
		return new URL(full).hostname.includes('.') ? full : null;
	} catch {
		return null;
	}
}

const TEXTS = { room: MAX_ROOM, note: MAX_NOTE, link: MAX_LINK } as const;
const NUMBERS = {
	quantity: [1, MAX_QUANTITY],
	price: [0, MAX_PRICE],
	sold_for: [0, MAX_PRICE]
} as const;

/** What keeps a name from being saved. */
export function nameProblem(name: string): 'invalid' | 'personnummer' | null {
	return name.trim() ? textProblem(name, MAX_NAME) : 'invalid';
}

/** Checks a posted change. Empty text clears a field; the database checks the same. */
export function parseItemChange(raw: unknown): Parsed {
	const invalid: Parsed = { ok: false, problem: 'invalid' };
	if (!isObject(raw) || typeof raw.id !== 'string' || !UUID.test(raw.id)) return invalid;
	const change: ItemChange = { id: raw.id };
	if (raw.remove === true) return { ok: true, change: { ...change, remove: true } };

	if (raw.list !== undefined) {
		if (!isList(raw.list) || raw.name === undefined) return invalid;
		change.list = raw.list;
	}
	if (raw.name !== undefined) {
		if (typeof raw.name !== 'string') return invalid;
		const problem = nameProblem(raw.name);
		if (problem) return { ok: false, problem };
		change.name = raw.name.trim();
	}
	for (const field of ['room', 'note', 'link'] as const) {
		const value = raw[field];
		if (value === undefined) continue;
		if (value !== null && typeof value !== 'string') return invalid;
		const problem = textProblem(value ?? '', TEXTS[field]);
		if (problem) return { ok: false, problem };
		const text = value?.trim() || null;
		if (field === 'link' && text && webAddress(text) !== text) return invalid;
		change[field] = text;
	}
	for (const field of ['quantity', 'price', 'sold_for'] as const) {
		const value = raw[field];
		if (value === undefined) continue;
		const [min, max] = NUMBERS[field];
		if (
			value !== null &&
			!(Number.isInteger(value) && Number(value) >= min && Number(value) <= max)
		)
			return invalid;
		change[field] = value as number | null;
	}
	if (raw.needed !== undefined) {
		if (raw.needed !== null && !NEEDED.includes(raw.needed as Needed)) return invalid;
		change.needed = raw.needed as Needed | null;
	}
	if (raw.how !== undefined) {
		if (raw.how !== null && !HOWS.includes(raw.how as How)) return invalid;
		change.how = raw.how as How | null;
	}
	const who = raw.assignee_id;
	if (who !== undefined) {
		if (who !== null && (typeof who !== 'string' || !UUID.test(who))) return invalid;
		change.assignee_id = who;
	}
	if (raw.from_friends !== undefined) {
		if (typeof raw.from_friends !== 'boolean') return invalid;
		change.from_friends = raw.from_friends;
	}
	if (raw.tick !== undefined) {
		if (!isObject(raw.tick)) return invalid;
		const { at, was } = raw.tick;
		if ((at !== null && !isTime(at)) || (was !== undefined && !isTime(was))) return invalid;
		change.tick = { at, ...(was ? { was } : {}) };
	}
	return { ok: true, change };
}

// ---------------------------------------------------------------------------
// Changes not saved yet
// ---------------------------------------------------------------------------

export type PendingItem = Omit<ItemChange, 'id'> & {
	/** When a new thing was added, for its place in the list. */
	added?: string;
	/** What it was called, to say so when the other member has removed it. */
	of?: string;
	problem?: ItemProblem;
};
export type PendingItems = Record<string, PendingItem>;

/** What is sent of a waiting change. */
export function changeOf(id: string, pending: PendingItem): ItemChange {
	if (pending.remove) return { id, remove: true };
	const { added, of, problem, ...change } = pending;
	void [added, of, problem];
	return { id, ...change };
}

/** What still waits once `sent` is saved: what the member changed meanwhile. */
export function withoutSent(now: PendingItem, sent: PendingItem): PendingItem | null {
	const left = Object.entries(now).filter(
		([field, value]) =>
			field !== 'of' && JSON.stringify(value) !== JSON.stringify(sent[field as keyof PendingItem])
	);
	return left.length > 0 ? { ...Object.fromEntries(left), of: now.of } : null;
}

const NOTHING = {
	quantity: null,
	price: null,
	sold_for: null,
	link: null,
	room: null,
	needed: null,
	how: null,
	assignee_id: null,
	note: null,
	furniture_id: null,
	furniture: null,
	from_friends: false,
	brought_by: null,
	bringer: null,
	done_at: null,
	done_by: null
};

/** The saved things with the waiting changes laid over them, newest first. */
export function shownItems(
	saved: readonly MoveItem[],
	pending: PendingItems,
	me: string
): MoveItem[] {
	const ids = new Set(saved.map(({ id }) => id));
	const added = Object.entries(pending).flatMap(([id, { list, name, added }]): MoveItem[] =>
		list && name && !ids.has(id)
			? [{ ...NOTHING, id, list, name, created_at: added ?? new Date().toISOString() }]
			: []
	);
	return [...saved, ...added]
		.filter(({ id }) => !pending[id]?.remove)
		.map((item) => {
			const waiting = pending[item.id];
			if (!waiting) return item;
			const { tick, remove, problem, added, of, list, ...fields } = waiting;
			void [remove, problem, added, of, list];
			// As the database does it: the first tick counts.
			const ticked =
				!tick || (tick.at && item.done_at)
					? {}
					: { done_at: tick.at, done_by: tick.at ? me : null };
			return { ...item, ...fields, ...ticked };
		})
		.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

// ---------------------------------------------------------------------------
// What the lists say
// ---------------------------------------------------------------------------

export type GroupKey = Needed | 'open' | 'done';
export type ItemGroup = { key: GroupKey; items: MoveItem[] };

/** Where a thing belongs: by when it is needed, if anyone has said, until it is ticked. */
export function groupOf(item: MoveItem): GroupKey {
	if (item.done_at) return 'done';
	return (item.list === 'buy' && item.needed) || 'open';
}

/**
 * A list in its groups, without the empty ones: things to buy by when they are
 * needed, after those nobody has said it of, and what is ticked last. `held` names
 * the group of what keeps its place while the member is busy with it.
 */
export function groupItems(
	items: readonly MoveItem[],
	list: ListName,
	held: Readonly<Record<string, GroupKey>> = {}
): ItemGroup[] {
	const all = items.filter((item) => item.list === list);
	const groups = (['open', ...NEEDED, 'done'] as const).map((key) => ({
		key,
		items: all.filter((item) => (held[item.id] ?? groupOf(item)) === key)
	}));
	groups
		.at(-1)!
		.items.sort((a, b) => Date.parse(b.done_at ?? '') - Date.parse(a.done_at ?? '') || 0);
	return groups.filter((group) => group.items.length > 0);
}

const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The thing with this name that is left on the list, so that nobody buys it twice. */
export const alreadyOn = (items: readonly MoveItem[], list: ListName, name: string) =>
	items.find((item) => item.list === list && !item.done_at && plain(item.name) === plain(name));

/**
 * The members who do not have this on the list of who to tell: each has an
 * employer of their own. One that is nobody's in particular is both's.
 */
export const withoutOwn = (
	items: readonly Pick<MoveItem, 'list' | 'name' | 'assignee_id'>[],
	name: string,
	members: readonly string[]
): string[] => {
	const there = items.filter((item) => item.list === 'tell' && plain(item.name) === plain(name));
	return there.some((item) => item.assignee_id === null)
		? []
		: members.filter((id) => !there.some((item) => item.assignee_id === id));
};

/**
 * Whether Skatteverket tells them, or is the one to tell: the authorities that
 * `WhoKnows.svelte` names. Only their own names, never a guess from a part of one.
 */
export function toldAnyway(name: string): 'skatteverket' | 'authority' | null {
	const said = plain(name);
	if (said === 'skatteverket') return 'skatteverket';
	return [
		'försäkringskassan',
		'pensionsmyndigheten',
		'csn',
		'arbetsförmedlingen',
		'transportstyrelsen'
	].includes(said)
		? 'authority'
		: null;
}

/** Whether two names say the same thing. */
export const sameName = (a: string, b: string) => plain(a) === plain(b);

/** The things in a pasted list, one per line, without its bullets, boxes and numbers. */
export const pastedNames = (text: string): string[] =>
	text
		.split(/[\r\n]+/)
		.map((line) => line.replace(/^\s*(?:(?:[-*•–]|\[[ xX]?\]|\d+[.)])\s+)+/, '').trim())
		.filter(Boolean);

/** Somebody brings it, and nobody has taken it off the link since. */
export const broughtItem = ({ from_friends, bringer }: MoveItem) =>
	from_friends && bringer !== null;

/** What amounts add up to, and how many things have none. */
export type Sum = { total: number; missing: number };

function sum(amounts: (number | null)[]): Sum {
	return {
		total: amounts.reduce<number>((total, amount) => total + (amount ?? 0), 0),
		missing: amounts.filter((amount) => amount === null).length
	};
}

/** What is left to buy, for at most, without what a friend brings; null when nothing is. */
export function leftToBuy(items: readonly MoveItem[]): Sum | null {
	const left = items.filter((item) => item.list === 'buy' && !item.done_at && !broughtItem(item));
	return left.length > 0 ? sum(left.map((item) => item.price)) : null;
}

/** What has been sold, and for how much; null when nothing has. */
export function soldFor(items: readonly MoveItem[]): Sum | null {
	const sold = items.filter((item) => item.list === 'part' && item.how === 'sell' && item.done_at);
	return sold.length > 0 ? sum(sold.map((item) => item.sold_for)) : null;
}

/** How many things are left on each list, for the row on Flytten. */
export function listCounts(items: readonly Pick<MoveItem, 'list' | 'done_at'>[]) {
	const left = (list: ListName) =>
		items.filter((item) => item.list === list && !item.done_at).length;
	return { buy: left('buy'), part: left('part'), tell: left('tell'), total: items.length };
}

// ---------------------------------------------------------------------------
// Kept on the device until saved
// ---------------------------------------------------------------------------

const KEPT_PREFIX = 'flyttapp:move-lists:';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** Per member as well as per home: two members may share a device. */
export const keptListsKey = (userId: string, listingId: string) =>
	`${KEPT_PREFIX}${userId}:${listingId}`;

export const keepLists = (pending: PendingItems, now: number) =>
	JSON.stringify({ at: now, items: pending });

/** What was kept, or null when there is nothing, it is too old or it does not fit any more. */
export function parseKeptLists(raw: string | null, now: number): PendingItems | null {
	if (!raw) return null;
	let kept: unknown;
	try {
		kept = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isObject(kept) || typeof kept.at !== 'number' || now - kept.at >= KEPT_MS) return null;
	if (!isObject(kept.items)) return null;
	const items = Object.entries(kept.items).filter(
		([id, item]) => isObject(item) && parseItemChange(changeOf(id, item)).ok
	);
	return items.length > 0 ? (Object.fromEntries(items) as PendingItems) : null;
}

/** Whether this device holds changes the server does not have. */
export const hasKeptLists = (
	storage: Pick<Storage, 'getItem'>,
	userId: string,
	listingId: string,
	now = Date.now()
) => parseKeptLists(storage.getItem(keptListsKey(userId, listingId)), now) !== null;

/** Removes what is kept on this device: what is too old, or everything when a member signs out. */
export function dropKeptLists(
	storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>,
	which: 'old' | 'all',
	now = Date.now()
): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys)
		if (
			key?.startsWith(KEPT_PREFIX) &&
			(which === 'all' || !parseKeptLists(storage.getItem(key), now))
		)
			storage.removeItem(key);
}
