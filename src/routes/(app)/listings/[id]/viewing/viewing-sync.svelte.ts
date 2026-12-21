import {
	keepViewing,
	MAX_ANSWER_CHARS,
	nothingPending,
	parseKeptViewing,
	pendingCount,
	textProblem,
	type Pending,
	type PendingItem,
	type ViewingChange,
	type ViewingKind,
	type ViewingProblem,
	type ViewingRow
} from '#lib/viewing.ts';

type Answer = { ok: true } | { ok: false; problem?: ViewingProblem };

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where unsaved changes are kept on this device. */
	key: string;
	rows: ViewingRow[];
};

const TYPING_MS = 800;
const POLL_MS = 20_000;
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
	pending = $state<Pending>(nothingPending());
	/** Notes saved in this visit, shown after the ones the page came with. */
	savedNotes = $state<string[]>([]);
	sending = $state(false);
	/** The last attempt did not reach the server. */
	failed = $state(false);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#typing: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;

	constructor(options: Options) {
		this.#options = options;
		this.rows = options.rows;
	}

	get count(): number {
		return pendingCount(this.pending);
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
			// A change still in its typing pause goes out as the page is left; one
			// that fails now stays on the device, and the feed says so.
			this.#left = true;
			this.#sendNow();
		};
	};

	tick(kind: ViewingKind, item: string, done: boolean) {
		this.#change(kind, item, { done });
		this.#sendNow();
	}

	/** Every keystroke is kept; it is sent after a pause, or when the field is left. */
	answer(kind: ViewingKind, item: string, answer: string) {
		const problem = textProblem(answer, MAX_ANSWER_CHARS) ?? undefined;
		this.#change(kind, item, { answer, problem });
		clearTimeout(this.#typing);
		this.#typing = setTimeout(() => this.#sendNow(), TYPING_MS);
	}

	add(kind: ViewingKind, item: string) {
		this.#change(kind, item, { done: false, remove: undefined });
		this.#sendNow();
	}

	remove(kind: ViewingKind, item: string) {
		this.pending.items[item] = { kind, remove: true };
		this.#keep();
		this.#sendNow();
	}

	draft(text: string) {
		this.pending.draft = text;
		this.#keep();
	}

	addNote(body: string) {
		this.pending.notes.push(body);
		this.pending.draft = '';
		this.#keep();
		this.#sendNow();
	}

	/** Sends what waits right now, for the "Try again" button and a field that is left. */
	#sendNow = () => {
		clearTimeout(this.#typing);
		clearTimeout(this.#retry);
		void this.#flush();
	};
	send = this.#sendNow;

	#change(kind: ViewingKind, item: string, change: Partial<PendingItem>) {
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
				if (change.done === undefined) delete pending.items[item];
			}
			if (textProblem(pending.draft, Infinity)) pending.draft = '';
			if (pendingCount(pending) > 0 || pending.draft.trim())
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
			if (change.problem) continue;
			const { kind, done, answer, remove } = change;
			const result = await this.#post(
				remove ? { type: 'remove', item } : { type: 'item', kind, item, done, answer }
			);
			const now = Object.hasOwn(this.pending.items, item) ? this.pending.items[item] : undefined;
			const unchanged = JSON.stringify(now) === JSON.stringify(change);
			if (result.ok) {
				// Changed while it was on its way: what is new goes in the next turn.
				if (unchanged) delete this.pending.items[item];
				else this.#again = true;
			} else if (result.problem) {
				if (unchanged && now) now.problem = result.problem;
			} else {
				return false;
			}
			this.#keep();
		}
		while (this.pending.notes.length > 0) {
			const body = this.pending.notes[0];
			const result = await this.#post({ type: 'note', body });
			if (!result.ok && !result.problem) return false;
			this.pending.notes.shift();
			if (result.ok) this.savedNotes.push(body);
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
				rows?: ViewingRow[] | null;
				problem?: ViewingProblem;
			};
			if (response.status === 422) return { ok: false, problem: answer.problem ?? 'invalid' };
			if (!response.ok) return { ok: false };
			this.#version += 1;
			if (answer.rows) this.rows = answer.rows;
			return { ok: true };
		} catch {
			return { ok: false };
		}
	}

	/** What the other member has ticked since. A failure says nothing: the next one tries again. */
	async #read() {
		const version = this.#version;
		try {
			const response = await fetch(this.#options.url, {
				headers: { accept: 'application/json' },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			if (!response.ok) return;
			const answer = (await response.json()) as { rows: ViewingRow[] };
			if (version === this.#version && !this.sending) this.rows = answer.rows;
		} catch {
			// No connection.
		}
	}
}
