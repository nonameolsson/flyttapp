import type { ViewingPhoto } from '#lib/viewing/photo.ts';
import { hasPersonnummer } from '#lib/finance/finance.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	measureKey,
	parseMeasureChange,
	type Measure,
	type MeasureChange,
	type PendingMeasure
} from '#lib/plan-measure.ts';
import { RATING_PREFIX } from '#lib/ratings.ts';
import { distanceKm } from '#lib/scoring.ts';

/**
 * The page for use during a viewing (issue #193, spec 7.15): the household's
 * shared checklist, its questions for the landlord, and when the feed offers
 * the page. Pure, so it can be tested; the browser's queue of unsaved changes
 * is `viewing-sync.svelte.ts` beside the page.
 */

export const VIEWING_KINDS = ['check', 'question'] as const;
export type ViewingKind = (typeof VIEWING_KINDS)[number];

/** How a check turned out, one tap each. A question is ticked and answered instead. */
export const VIEWING_MARKS = ['good', 'fair', 'poor'] as const;
export type ViewingMark = (typeof VIEWING_MARKS)[number];

export const markLabel: Record<ViewingMark, () => string> = {
	good: () => m.viewing_mark_good(),
	fair: () => m.viewing_mark_fair(),
	poor: () => m.viewing_mark_poor()
};

/** The viewing's steps, in order; the address says which one is open (`?step=`). */
export const VIEWING_STEPS = ['look', 'ask', 'measure', 'rate'] as const;
export type ViewingStep = (typeof VIEWING_STEPS)[number];

export const isViewingStep = (value: unknown): value is ViewingStep =>
	VIEWING_STEPS.includes(value as ViewingStep);

/** The checklist every viewing starts with, by the key it is stored under. */
export const CHECK_ITEMS = [
	'water_pressure',
	'mobile_coverage',
	'damp',
	'laundry',
	'storage',
	'windows',
	'parking',
	'noise'
] as const;
export type CheckItem = (typeof CHECK_ITEMS)[number];

export const checkLabel: Record<CheckItem, () => string> = {
	water_pressure: () => m.viewing_item_water_pressure(),
	mobile_coverage: () => m.viewing_item_mobile_coverage(),
	damp: () => m.viewing_item_damp(),
	laundry: () => m.viewing_item_laundry(),
	storage: () => m.viewing_item_storage(),
	windows: () => m.viewing_item_windows(),
	parking: () => m.viewing_item_parking(),
	noise: () => m.viewing_item_noise()
};

/** An item's name: a standard check's in the reader's language, and otherwise its own text. */
export function itemLabel(item: string): string {
	return Object.hasOwn(checkLabel, item) ? checkLabel[item as CheckItem]() : item;
}

export const MAX_ITEM_CHARS = 300;
export const MAX_ANSWER_CHARS = 500;
export const MAX_NOTE_CHARS = 5000;

/** A saved item, as the page and its endpoint pass it. */
export type ViewingRow = {
	kind: ViewingKind;
	item: string;
	done: boolean;
	mark: ViewingMark | null;
	answer: string | null;
	updated_by: string | null;
	updated_at: string;
};

/** A note on the listing, oldest first where several are passed. */
export type ViewingNote = {
	id: string;
	author_id: string | null;
	body: string;
	created_at: string;
};

/** What both phones show: the page's endpoint answers with it. */
export type ViewingState = {
	rows: ViewingRow[];
	notes: ViewingNote[];
	photos: ViewingPhoto[];
	measures: Measure[];
};

/** A point worth asking from the listing's AI summary: stored by `item`, shown as `text`. */
export type ViewingFlag = { item: string; text: string; quote: string | null };

/** Why a change cannot be saved as it is. */
export type ViewingProblem = 'invalid' | 'personnummer';

/** The other member's answer to an item, saved while this member wrote theirs. */
export type OtherAnswer = { answer: string; by: string | null };

/** An item's change on its way to the server: only the fields the member changed. */
export type PendingItem = {
	kind: ViewingKind;
	done?: boolean;
	mark?: ViewingMark | null;
	answer?: string;
	/** The saved answer this member saw when writing theirs. */
	was?: string;
	remove?: true;
	problem?: ViewingProblem;
	/** Waits for the member to say what happens to the other's answer. */
	theirs?: OtherAnswer;
};

/** Everything not saved yet, and the note being written. */
export type Pending = {
	items: Record<string, PendingItem>;
	/** Measurements (7.21), by `measureKey()`. */
	measures: Record<string, PendingMeasure>;
	/** Rooms on no floor plan, added here to be measured (7.21); their names are kept, not sent. */
	rooms: string[];
	notes: string[];
	draft: string;
};

export const nothingPending = (): Pending => ({
	items: {},
	measures: {},
	rooms: [],
	notes: [],
	draft: ''
});

/** How many changes the server has not saved. A note still being written is not one. */
export function pendingCount(pending: Pending): number {
	return (
		Object.keys(pending.items).length + Object.keys(pending.measures).length + pending.notes.length
	);
}

/** An item as the page shows it: the saved row with the member's unsaved changes over it. */
export type ViewingItem = {
	kind: ViewingKind;
	item: string;
	text: string;
	quote: string | null;
	/** A check that is marked or not there, or a question that is asked. A note on a check does
	    not judge it: it can be written the evening before. */
	done: boolean;
	mark: ViewingMark | null;
	/** The home has none, such as parking: the check's own `done`, without a mark. */
	absent: boolean;
	answer: string;
	/** Added by a member, so it can be removed. */
	own: boolean;
	unsaved: boolean;
	problem: ViewingProblem | null;
	theirs: OtherAnswer | null;
	updatedBy: string | null;
	updatedAt: string | null;
};

/** The standard checks, the summary's questions, then what the members added, oldest first. */
export function viewingItems(
	rows: readonly ViewingRow[],
	flags: readonly ViewingFlag[],
	pending: Pending
): ViewingItem[] {
	const saved = new Map(rows.map((row) => [row.item, row]));
	const known = new Map<string, Pick<ViewingItem, 'kind' | 'text' | 'quote'>>();
	for (const item of CHECK_ITEMS)
		known.set(item, { kind: 'check', text: checkLabel[item](), quote: null });
	for (const flag of flags)
		if (!known.has(flag.item))
			known.set(flag.item, { kind: 'question', text: flag.text, quote: flag.quote });

	const keys = new Set([...known.keys(), ...saved.keys(), ...Object.keys(pending.items)]);
	return [...keys].flatMap((item): ViewingItem[] => {
		const base = known.get(item);
		const row = saved.get(item);
		const change = Object.hasOwn(pending.items, item) ? pending.items[item] : undefined;
		if (change?.remove) return [];
		const kind = base?.kind ?? row?.kind ?? change?.kind ?? 'check';
		const mark = change?.mark === undefined ? (row?.mark ?? null) : change.mark;
		const answer = change?.answer ?? row?.answer ?? '';
		const ticked = change?.done ?? row?.done ?? false;
		const absent = kind === 'check' && mark === null && ticked;
		return [
			{
				kind,
				item,
				text: base?.text ?? item,
				quote: base?.quote ?? null,
				done: kind === 'check' ? mark !== null || absent : ticked,
				mark,
				absent,
				answer,
				own: !base,
				unsaved: change !== undefined,
				problem: change?.problem ?? null,
				theirs: change?.theirs ?? null,
				updatedBy: row?.updated_by ?? null,
				updatedAt: row?.updated_at ?? null
			}
		];
	});
}

/** What the household found out: what is marked, answered or not there. */
export const isFinding = ({ mark, answer, absent }: ViewingItem) =>
	mark !== null || answer !== '' || absent;

/** The same from what is saved, for the listing page. */
export function viewingFindings(
	rows: readonly ViewingRow[],
	flags: readonly ViewingFlag[]
): ViewingItem[] {
	return viewingItems(rows, flags, nothingPending()).filter(isFinding);
}

/** Who did something, and when. */
export type Signature = { by: string | null; at: string };

/**
 * Who marked a check and who wrote its note. A saved row only says who changed it last, so
 * this is worked out from what has changed since the page opened; what is not known is left out.
 */
export type Signed = {
	mark?: Signature;
	answer?: Signature;
	/** The other member's mark that the present one took the place of; `by` is undefined when it
	    is not certain whose it was. */
	before?: { by: string | null | undefined; mark: ViewingMark };
};

/** The signatures after `rows` have taken the place of `earlier` (null when the page opens). */
export function signRows(
	rows: readonly ViewingRow[],
	earlier: readonly ViewingRow[] | null,
	known?: ReadonlyMap<string, Signed>
): Map<string, Signed> {
	const old = new Map(earlier?.map((row) => [row.item, row]));
	return new Map(
		rows.map((row): [string, Signed] => {
			const now: Signature = { by: row.updated_by, at: row.updated_at };
			const was = old.get(row.item);
			const isMarked = row.mark !== null || row.done;
			if (!was && earlier === null) {
				// Only one of the two is there, so the last change was about that.
				if (isMarked && row.answer) return [row.item, {}];
				return [row.item, { ...(isMarked && { mark: now }), ...(row.answer && { answer: now }) }];
			}
			const signed: Signed = { ...known?.get(row.item) };
			if ((row.answer ?? '') !== (was?.answer ?? '')) signed.answer = now;
			if (row.mark !== (was?.mark ?? null) || row.done !== (was?.done ?? false)) {
				const by = signed.mark?.by;
				const isTheirs = by === undefined ? was?.updated_by !== now.by : by !== now.by;
				if (was?.mark && row.mark && row.mark !== was.mark && isTheirs)
					signed.before = { by, mark: was.mark };
				else if (row.mark === null || row.mark === signed.before?.mark) delete signed.before;
				signed.mark = now;
			}
			if (!isMarked) delete signed.mark;
			if (!row.answer) delete signed.answer;
			return [row.item, signed];
		})
	);
}

/** The item a member is about to add again, whatever its case, or undefined. */
export function sameItem(items: readonly ViewingItem[], text: string): ViewingItem | undefined {
	const wanted = text.trim().toLocaleLowerCase();
	return items.find(
		({ item, text: shown }) =>
			shown.toLocaleLowerCase() === wanted || item.toLocaleLowerCase() === wanted
	);
}

/** What keeps a text from being saved, or null. The database checks the same. */
export function textProblem(text: string, max: number): ViewingProblem | null {
	if (text.trim().length > max) return 'invalid';
	return hasPersonnummer(text) ? 'personnummer' : null;
}

/** The check a posted photo was taken for, or null: a photo is saved either way. */
export function parsePhotoItem(raw: unknown): string | null {
	const item = typeof raw === 'string' ? raw.trim() : '';
	return item && !textProblem(item, MAX_ITEM_CHARS) ? item : null;
}

/** One change as the page posts it. */
export type ViewingChange =
	| {
			type: 'item';
			kind: ViewingKind;
			item: string;
			done?: boolean;
			mark?: ViewingMark | null;
			answer?: string | null;
			/** The answer the member saw, so the other's newer one is not replaced unseen. */
			was?: string;
	  }
	| { type: 'remove'; item: string }
	| { type: 'note'; body: string }
	| { type: 'measure'; measure: MeasureChange };

export type ParsedChange =
	{ ok: true; change: ViewingChange } | { ok: false; problem: ViewingProblem };

/** Checks a posted change. An empty answer clears it. */
export function parseViewingChange(raw: unknown): ParsedChange {
	const invalid: ParsedChange = { ok: false, problem: 'invalid' };
	if (typeof raw !== 'object' || raw === null) return invalid;
	const { type, kind, item, done, mark, answer, was, body } = raw as Record<string, unknown>;

	if (type === 'note') {
		if (typeof body !== 'string' || !body.trim()) return invalid;
		const problem = textProblem(body, MAX_NOTE_CHARS);
		return problem
			? { ok: false, problem }
			: { ok: true, change: { type: 'note', body: body.trim() } };
	}

	if (type === 'measure') {
		const measure = parseMeasureChange((raw as { measure?: unknown }).measure);
		if (!measure) return invalid;
		const problem = textProblem(measure.room, MAX_ITEM_CHARS);
		return problem ? { ok: false, problem } : { ok: true, change: { type: 'measure', measure } };
	}

	if (typeof item !== 'string' || !item.trim()) return invalid;
	const name = item.trim();
	if (type === 'remove') return { ok: true, change: { type: 'remove', item: name } };
	if (type !== 'item' || !VIEWING_KINDS.includes(kind as ViewingKind)) return invalid;
	if (done !== undefined && typeof done !== 'boolean') return invalid;
	if (mark !== undefined && mark !== null && !VIEWING_MARKS.includes(mark as ViewingMark))
		return invalid;
	if (answer !== undefined && answer !== null && typeof answer !== 'string') return invalid;
	if (was !== undefined && typeof was !== 'string') return invalid;
	const problem = textProblem(name, MAX_ITEM_CHARS) ?? textProblem(answer ?? '', MAX_ANSWER_CHARS);
	if (problem) return { ok: false, problem };
	return {
		ok: true,
		change: {
			type: 'item',
			kind: kind as ViewingKind,
			item: name,
			...(done === undefined ? {} : { done }),
			...(mark === undefined ? {} : { mark: mark as ViewingMark | null }),
			...(answer === undefined ? {} : { answer: answer?.trim() || null }),
			...(was === undefined ? {} : { was: was.trim() })
		}
	};
}

// ---------------------------------------------------------------------------
// Changes kept on the device until they are saved
// ---------------------------------------------------------------------------

const KEPT_PREFIX = 'flyttapp:viewing:';
/** Long enough to find the phone's changes again, not for ever. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;

/** Per member as well as per listing: two members may share a device. */
export function keptViewingKey(userId: string, listingId: string): string {
	return `${KEPT_PREFIX}${userId}:${listingId}`;
}

export function keepViewing(pending: Pending, now: number): string {
	return JSON.stringify({ at: now, ...pending });
}

/** What was kept, or null when there is nothing, it is too old or it does not fit any more. */
export function parseKeptViewing(raw: string | null, now: number): Pending | null {
	if (!raw) return null;
	let kept: Record<string, unknown>;
	try {
		kept = JSON.parse(raw) as Record<string, unknown>;
	} catch {
		return null;
	}
	if (typeof kept?.at !== 'number' || now - kept.at >= KEPT_MS) return null;
	if (typeof kept.items !== 'object' || kept.items === null || !Array.isArray(kept.notes))
		return null;
	const pending = nothingPending();
	for (const [item, value] of Object.entries(kept.items as Record<string, unknown>)) {
		const change = value as Partial<PendingItem> | null;
		if (!change || !VIEWING_KINDS.includes(change.kind as ViewingKind)) continue;
		pending.items[item] = {
			kind: change.kind as ViewingKind,
			...(typeof change.done === 'boolean' ? { done: change.done } : {}),
			...(change.mark === null || VIEWING_MARKS.includes(change.mark as ViewingMark)
				? { mark: change.mark }
				: {}),
			...(typeof change.answer === 'string' ? { answer: change.answer } : {}),
			...(typeof change.was === 'string' ? { was: change.was } : {}),
			...(change.remove === true ? { remove: true } : {})
		};
	}
	for (const value of Object.values(kept.measures ?? {})) {
		const measure = parseMeasureChange(value);
		if (measure) pending.measures[measureKey(measure)] = measure;
	}
	if (Array.isArray(kept.rooms))
		pending.rooms = kept.rooms.filter((room): room is string => typeof room === 'string');
	pending.notes = kept.notes.filter((note): note is string => typeof note === 'string');
	pending.draft = typeof kept.draft === 'string' ? kept.draft : '';
	return pending;
}

/** The listings this member has unsaved changes for on this device. */
export function keptViewings(storage: Store, userId: string, now = Date.now()): string[] {
	const prefix = keptViewingKey(userId, '');
	return Array.from({ length: storage.length }, (_, i) => storage.key(i)).flatMap((key) => {
		if (!key?.startsWith(prefix)) return [];
		const kept = parseKeptViewing(storage.getItem(key), now);
		return kept && (pendingCount(kept) > 0 || kept.draft.trim()) ? [key.slice(prefix.length)] : [];
	});
}

/**
 * The listing of a viewing page's address, or null: the page that says "no connection" stands
 * at the address it could not open.
 */
export const viewingAt = (pathname: string): string | null =>
	/^\/listings\/([^/]+)\/viewing\/?$/.exec(pathname)?.[1] ?? null;

/** Whether anyone on this device has unsaved changes or an unsaved rating for a listing. */
export function isViewingKept(storage: Store, listingId: string, now = Date.now()): boolean {
	return Array.from({ length: storage.length }, (_, i) => storage.key(i)).some((key) => {
		if (!key?.endsWith(`:${listingId}`)) return false;
		if (key.startsWith(RATING_PREFIX)) return true;
		if (!key.startsWith(KEPT_PREFIX)) return false;
		const kept = parseKeptViewing(storage.getItem(key), now);
		return kept !== null && (pendingCount(kept) > 0 || kept.draft.trim() !== '');
	});
}

/** Removes what is kept on this device: what is too old, or everything when a member signs out. */
export function dropKeptViewings(storage: Store, which: 'old' | 'all', now = Date.now()): void {
	const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
	for (const key of keys) {
		if (!key?.startsWith(KEPT_PREFIX)) continue;
		if (which === 'all' || !parseKeptViewing(storage.getItem(key), now)) storage.removeItem(key);
	}
}

// ---------------------------------------------------------------------------
// When the app offers the page
// ---------------------------------------------------------------------------

const HOUR_MS = 60 * 60 * 1000;
export const OPENS_BEFORE_MS = HOUR_MS;
export const CLOSES_AFTER_MS = 3 * HOUR_MS;

/** From one hour before the viewing to three hours after it. */
export function isViewingTime(viewingAt: string, now: number): boolean {
	const at = Date.parse(viewingAt);
	return now >= at - OPENS_BEFORE_MS && now <= at + CLOSES_AFTER_MS;
}

/** This close to the home counts as having arrived. */
export const ARRIVED_KM = 0.2;

/**
 * Whether the phone is at the home. A position less exact than the distance
 * itself (an approximate location) never counts.
 */
export function hasArrived(
	position: { lat: number; lng: number; accuracy: number },
	home: { lat: number | null; lng: number | null }
): boolean {
	if (home.lat === null || home.lng === null) return false;
	if (position.accuracy > ARRIVED_KM * 1000) return false;
	return distanceKm(position, { lat: home.lat, lng: home.lng }) <= ARRIVED_KM;
}
