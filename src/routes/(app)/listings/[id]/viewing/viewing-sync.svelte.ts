import {
	keepViewing,
	MAX_ANSWER_CHARS,
	MAX_NOTE_CHARS,
	nothingPending,
	parseKeptViewing,
	pendingCount,
	signRows,
	textProblem,
	type OtherAnswer,
	type Pending,
	type PendingItem,
	type ViewingChange,
	type ViewingItem,
	type ViewingKind,
	type ViewingMark,
	type ViewingProblem,
	type ViewingNote,
	type ViewingRow,
	type ViewingState
} from '#lib/viewing.ts';
import {
	isDoor,
	MEASURED_SIDES,
	measureKey,
	withChanges,
	type Measure,
	type MeasureChange,
	type OtherMeasure
} from '#lib/plan-measure.ts';
import type { ViewingPhoto } from '#lib/viewing/photo.ts';

type Theirs = OtherAnswer | OtherMeasure;
type Answer = { ok: true } | { ok: false; problem?: ViewingProblem; theirs?: Theirs };

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where unsaved changes are kept on this device. */
	key: string;
	rows: ViewingRow[];
	notes: ViewingNote[];
	photos: ViewingPhoto[];
	measures: Measure[];
};

const TYPING_MS = 800;
/** Two people stand in the same home: soon enough to divide the list between them. */
const POLL_MS = 5_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A weak signal can leave a request hanging; past this it is tried again. */
const TIMEOUT_MS = 15_000;

/**
 * Saves the viewing page's changes (issue #193): each one is kept in the
 * browser first, sent on its own, and dropped once the server has it. Without
 * reception they wait, and go out again when the connection is back.
 *
 * Never reloads the page's data through SvelteKit: a failed load would put
 * the error page over the checklist in a basement without coverage.
 */
export class ViewingSync {
	rows = $state<ViewingRow[]>([]);
	/** Who marked and who wrote, as far as it is known. */
	signed = $state.raw(signRows([], null));
	pending = $state<Pending>(nothingPending());
	/** The listing's notes, both members', oldest first. */
	notes = $state<ViewingNote[]>([]);
	/** The photos on the server, both members', oldest first. */
	photos = $state<ViewingPhoto[]>([]);
	/** What is measured, both members', without what is not saved yet. */
	#measures = $state<Measure[]>([]);
	/** The last note can still be taken back, so it is not sent yet. */
	#isNoteHeld = $state(false);
	/** How many notes this member has saved in this visit. */
	savedNotes = $state(0);
	sending = $state(false);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** Counts what the member has done, so a message about the last step can go. */
	edits = $state(0);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#typing: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;
	#reading = false;
	/** The saved answer behind each field the member has been in. */
	#seen: Record<string, string> = {};

	constructor(options: Options) {
		this.#options = options;
		this.rows = options.rows;
		this.signed = signRows(options.rows, null);
		this.notes = options.notes;
		this.photos = options.photos;
		this.#measures = options.measures;
	}

	/** What is measured, with this member's unsaved numbers in it. */
	readonly measures = $derived(withChanges(this.#measures, this.pending.measures));

	/** What waits to be saved; not a note that the member can still take back. */
	get count(): number {
		return pendingCount(this.pending) - (this.#isNoteHeld ? 1 : 0);
	}

	/** The last note of `pending.notes` can still be taken back. */
	get isNoteHeld(): boolean {
		return this.#isNoteHeld;
	}

	/** Attach to the page: picks up what was kept, and follows the other phone. */
	start = () => {
		this.#left = false;
		let kept: Pending | null = null;
		try {
			kept = parseKeptViewing(localStorage.getItem(this.#options.key), Date.now());
		} catch {
			// Storage off: changes live as long as the page.
		}
		if (kept) this.pending = kept;
		const wake = () => {
			if (document.visibilityState !== 'visible') {
				this.#isNoteHeld = false;
				this.#sendNow();
				return;
			}
			this.#retryMs = RETRY_MIN_MS;
			this.#sendNow();
			void this.#read();
		};
		const poll = setInterval(() => {
			if (document.visibilityState === 'visible' && !this.failed) void this.#read();
		}, POLL_MS);
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		this.#sendNow();
		return () => {
			clearInterval(poll);
			clearTimeout(this.#retry);
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			// A note still in its field is saved too; a change still in its typing pause goes out as the page is left; one
			// that fails now stays on the device, and the feed says so.
			this.saveDraft();
			this.#isNoteHeld = false;
			this.#left = true;
			this.#sendNow();
		};
	};

	tick(kind: ViewingKind, item: string, done: boolean) {
		this.#change(kind, item, { done });
		this.#sendNow();
	}

	mark(kind: ViewingKind, item: string, mark: ViewingMark | null) {
		this.#change(kind, item, { mark, done: false });
		this.#sendNow();
	}

	/** The home has none of it, or it has after all. */
	absent(item: string, absent: boolean) {
		this.#change('check', item, { mark: null, done: absent });
		this.#sendNow();
	}

	/** The member is in an answer's field and sees this text there. */
	see(item: string, answer: string) {
		this.#seen[item] = answer;
	}

	/** Every keystroke is kept; it is sent after a pause, or when the field is left. */
	answer(kind: ViewingKind, item: string, answer: string) {
		const problem = textProblem(answer, MAX_ANSWER_CHARS) ?? undefined;
		const waiting = Object.hasOwn(this.pending.items, item) ? this.pending.items[item] : undefined;
		const was = waiting?.was ?? this.#seen[item] ?? '';
		// Whoever has the answer has asked. An erased one leaves the tick to the member.
		const asked = kind === 'question' && answer.trim() !== '' ? { done: true } : {};
		this.#change(kind, item, { answer, problem, was, ...asked });
		clearTimeout(this.#typing);
		this.#typing = setTimeout(() => this.#sendNow(), TYPING_MS);
	}

	/** Both answers in the field, or only this member's: either way they have seen the other's. */
	settleAnswer(kind: ViewingKind, item: string, keep: 'both' | 'mine') {
		const { answer = '', theirs } = this.pending.items[item];
		if (!theirs) return;
		const text = [keep === 'both' ? theirs.answer : '', answer].filter(Boolean).join('\n');
		this.#change(kind, item, {
			answer: text,
			was: theirs.answer,
			theirs: undefined,
			problem: textProblem(text, MAX_ANSWER_CHARS) ?? undefined
		});
		this.#sendNow();
	}

	measure(change: MeasureChange) {
		this.edits += 1;
		const key = measureKey(change);
		const before = Object.hasOwn(this.pending.measures, key)
			? this.pending.measures[key]
			: undefined;
		const saved = this.#measures.find((measure) => measureKey(measure) === key);
		// What the member saw when they began, for the server to tell a newer one of the other's.
		const was = { ...change.was, ...before?.was };
		for (const side of MEASURED_SIDES)
			if (change[side] !== undefined && was[side] === undefined) was[side] = saved?.[side] ?? null;
		// The removal may not have arrived, so what it took away is said to be gone too.
		const gone = change.room
			? { width_cm: null, length_cm: null, width_ok: false, length_ok: false }
			: isDoor(change)
				? { door_cm: null }
				: { height_cm: null };
		this.pending.measures[key] = {
			...(before?.remove ? gone : before),
			...change,
			...(change.remove ? {} : { was }),
			theirs: undefined
		};
		this.#keep();
		this.#sendNow();
	}

	/** Whose numbers are right, when both measured the same wall: they have now seen the other's. */
	settleMeasure(key: string, keep: 'mine' | 'theirs') {
		const change = this.pending.measures[key];
		if (!change?.theirs) return;
		this.edits += 1;
		const { lengths } = change.theirs;
		change.was = { ...change.was, ...lengths };
		if (keep === 'theirs') {
			Object.assign(change, lengths);
			// Whether theirs was said to be right stays as they left it.
			if (lengths.width_cm !== undefined) delete change.width_ok;
			if (lengths.length_cm !== undefined) delete change.length_ok;
		}
		delete change.theirs;
		this.#keep();
		this.#sendNow();
	}

	/** A room on no floor plan stays in the list until it is taken away, measured or not. */
	keepRoom(room: string) {
		if (this.pending.rooms.includes(room)) return;
		this.pending.rooms.push(room);
		this.#keep();
	}

	dropRoom(room: string) {
		this.pending.rooms = this.pending.rooms.filter((name) => name !== room);
		this.#keep();
	}

	add(kind: ViewingKind, item: string) {
		this.#change(kind, item, { done: false, remove: undefined });
		this.#sendNow();
	}

	remove(kind: ViewingKind, item: string) {
		this.edits += 1;
		this.pending.items[item] = { kind, remove: true };
		this.#keep();
		this.#sendNow();
	}

	/** Puts a removed item back as it was. */
	restore({ kind, item, done, mark, absent, answer }: ViewingItem) {
		this.edits += 1;
		this.pending.items[item] = {
			kind,
			...(kind === 'question' ? { done } : { mark, done: absent }),
			...(answer ? { answer, was: '' } : {})
		};
		this.#keep();
		this.#sendNow();
	}

	draft(text: string) {
		this.edits += 1;
		this.pending.draft = text;
		this.#keep();
	}

	/**
	 * The note leaves its field and is saved; what cannot be saved stays there. With `hold` it
	 * waits on this device until `releaseNote()`, so that it can be taken back.
	 */
	saveDraft(hold = false): ViewingProblem | null {
		const body = this.pending.draft.trim();
		if (!body) return null;
		const problem = textProblem(body, MAX_NOTE_CHARS);
		if (problem) return problem;
		this.pending.notes.push(body);
		this.pending.draft = '';
		this.#isNoteHeld = hold;
		this.#keep();
		this.#sendNow();
		return null;
	}

	/** The note can no longer be taken back. */
	releaseNote() {
		if (!this.#isNoteHeld) return;
		this.#isNoteHeld = false;
		this.#sendNow();
	}

	/** The note is back in its field, before anything written there since. */
	takeNoteBack() {
		if (!this.#isNoteHeld) return;
		this.#isNoteHeld = false;
		const body = this.pending.notes.pop();
		this.draft([body, this.pending.draft].filter(Boolean).join('\n\n'));
	}

	/** Until what can be sent now has been sent, or could not be. */
	async settled() {
		this.#sendNow();
		while (this.sending) await new Promise((done) => setTimeout(done, 50));
	}

	/** Sends what waits right now, for the "Try again" button and a field that is left. */
	#sendNow = () => {
		clearTimeout(this.#typing);
		clearTimeout(this.#retry);
		void this.#flush();
	};
	send = this.#sendNow;

	#change(kind: ViewingKind, item: string, change: Partial<PendingItem>) {
		this.edits += 1;
		// Object.hasOwn: an item can be named "constructor".
		const before = Object.hasOwn(this.pending.items, item) ? this.pending.items[item] : undefined;
		this.pending.items[item] = { ...before, ...change, kind };
		this.#keep();
	}

	/** On this device until saved, without anything that must never be stored (spec 10). */
	#keep() {
		try {
			const pending = $state.snapshot(this.pending);
			for (const [item, change] of Object.entries(pending.items)) {
				if (!change.problem) continue;
				delete change.answer;
				if (change.done === undefined && change.mark === undefined) delete pending.items[item];
			}
			if (textProblem(pending.draft, Infinity)) pending.draft = '';
			if (pendingCount(pending) > 0 || pending.draft.trim() || pending.rooms.length > 0)
				localStorage.setItem(this.#options.key, keepViewing(pending, Date.now()));
			else localStorage.removeItem(this.#options.key);
		} catch {
			// Storage off or full: the changes stay on the page and are still sent.
		}
	}

	async #flush() {
		if (this.sending) {
			this.#again = true;
			return;
		}
		this.sending = true;
		try {
			do {
				this.#again = false;
				if (!(await this.#sendAll())) {
					this.failed = true;
					if (this.#left) return;
					this.#retry = setTimeout(this.#sendNow, this.#retryMs);
					this.#retryMs = Math.min(this.#retryMs * 2, RETRY_MAX_MS);
					return;
				}
				this.failed = false;
				this.#retryMs = RETRY_MIN_MS;
			} while (this.#again);
		} finally {
			this.sending = false;
		}
	}

	/** Every waiting change once, in turn; false when the server could not be reached. */
	async #sendAll(): Promise<boolean> {
		for (const item of Object.keys(this.pending.items)) {
			const change = $state.snapshot(this.pending.items[item]);
			if (change.problem || change.theirs) continue;
			const { kind, done, mark, answer, was, remove } = change;
			const result = await this.#post(
				remove ? { type: 'remove', item } : { type: 'item', kind, item, done, mark, answer, was }
			);
			const now = Object.hasOwn(this.pending.items, item) ? this.pending.items[item] : undefined;
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (result.ok) {
				// Changed while it was on its way: what is new goes in the next turn.
				if (answer !== undefined) this.#seen[item] = answer;
				if (unchanged) delete this.pending.items[item];
				else {
					if (now && answer !== undefined) now.was = answer;
					this.#again = true;
				}
			} else if (result.theirs && 'answer' in result.theirs) {
				if (now) now.theirs = result.theirs;
			} else if (result.problem) {
				if (unchanged && now) now.problem = result.problem;
			} else {
				return false;
			}
			this.#keep();
		}
		for (const key of Object.keys(this.pending.measures)) {
			const change = $state.snapshot(this.pending.measures[key]);
			if (change.theirs) continue;
			const result = await this.#post({ type: 'measure', measure: change });
			if (!result.ok && !result.problem && !result.theirs) return false;
			const now = Object.hasOwn(this.pending.measures, key)
				? this.pending.measures[key]
				: undefined;
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (!result.ok && result.theirs && 'lengths' in result.theirs) {
				if (now && unchanged) now.theirs = result.theirs;
				else this.#again = true;
			} else if (unchanged) delete this.pending.measures[key];
			else {
				if (now && result.ok)
					for (const side of MEASURED_SIDES)
						if (change[side] !== undefined) now.was = { ...now.was, [side]: change[side] };
				this.#again = true;
			}
			this.#keep();
		}
		while (this.pending.notes.length > (this.#isNoteHeld ? 1 : 0)) {
			const body = this.pending.notes[0];
			const result = await this.#post({ type: 'note', body });
			if (!result.ok && !result.problem) return false;
			this.pending.notes.shift();
			if (result.ok) this.savedNotes += 1;
			// Refused: back in the field, never thrown away.
			else this.pending.draft = [body, this.pending.draft].filter(Boolean).join('\n\n');
			this.#keep();
		}
		return true;
	}

	async #post(change: ViewingChange): Promise<Answer> {
		try {
			const response = await fetch(this.#options.url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify(change),
				// Signed out: the redirect to the sign-in page is not an answer.
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			const answer = (await response.json()) as {
				state?: ViewingState | null;
				problem?: ViewingProblem;
				theirs?: Theirs;
			};
			if (response.status === 409) return { ok: false, theirs: answer.theirs };
			if (response.status === 422) return { ok: false, problem: answer.problem ?? 'invalid' };
			if (!response.ok) return { ok: false };
			this.#version += 1;
			if (answer.state) this.#show(answer.state);
			return { ok: true };
		} catch {
			return { ok: false };
		}
	}

	/** A photo was saved or removed beside this queue: no older read may undo it. */
	photoSaved(photo: ViewingPhoto) {
		this.#version += 1;
		if (!this.photos.some(({ id }) => id === photo.id)) this.photos.push(photo);
	}

	photoRemoved(id: string) {
		this.#version += 1;
		this.photos = this.photos.filter((photo) => photo.id !== id);
	}

	#show({ rows, notes, photos, measures }: ViewingState) {
		this.signed = signRows(rows, this.rows, this.signed);
		this.rows = rows;
		this.notes = notes;
		this.photos = photos;
		this.#measures = measures;
	}

	/**
	 * What the other member has done since. One at a time, as an answer can take
	 * longer than the pause. A failure says nothing: the next one tries again.
	 */
	async #read() {
		if (this.#reading) return;
		this.#reading = true;
		const version = this.#version;
		try {
			const response = await fetch(this.#options.url, {
				headers: { accept: 'application/json' },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			if (!response.ok) return;
			const state = (await response.json()) as ViewingState;
			if (version === this.#version && !this.sending) this.#show(state);
		} catch {
			// No connection.
		} finally {
			this.#reading = false;
		}
	}
}
