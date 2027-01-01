import {
	changeOf,
	keepLists,
	parseKeptLists,
	shownItems,
	withoutSent,
	type ItemChange,
	type ItemDetails,
	type ItemProblem,
	type ListName,
	type MoveItem,
	type PendingItem,
	type PendingItems
} from '#lib/move-lists.ts';
import { follow } from '#lib/viewing/follow.ts';

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where unsaved changes are kept on this device. */
	key: string;
	items: MoveItem[];
	/** How many pieces of furniture are left to decide about. */
	undecided: number;
	me: string;
};

const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A weak signal can leave a request hanging; past this it is tried again. */
const TIMEOUT_MS = 15_000;

const nowText = (later = 0) => new Date(Date.now() + later).toISOString();

/**
 * Saves the changes to the lists (issue #394), as `box-sync.svelte.ts` saves the
 * moving boxes': each is kept in the browser first, sent on its own, and dropped
 * once the server has it. Without reception they wait, and go out again when the
 * connection is back. Two members' changes to the same field: the last one counts.
 */
export class ListSync {
	items = $state.raw<MoveItem[]>([]);
	undecided = $state(0);
	pending = $state<PendingItems>({});
	sending = $state(false);
	/** The last attempt did not reach the server. */
	failed = $state(false);
	/** What this member changed after the other one had removed it. */
	gone = $state<string | null>(null);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;
	#reading = false;
	/** Names the last answer to a read, so that the next one has a body only when there is news. */
	#etag = '';

	constructor(options: Options) {
		this.#options = options;
		this.items = options.items;
		this.undecided = options.undecided;
	}

	/** The lists as the member sees them. */
	get shown(): MoveItem[] {
		return shownItems(this.items, this.pending, this.#options.me);
	}

	get count(): number {
		return Object.keys(this.pending).length;
	}

	/** A thing had no room on the lists. */
	get full(): boolean {
		return Object.values(this.pending).some(({ problem }) => problem === 'full');
	}

	/** Attach to the page: picks up what was kept, and follows the other phone. */
	start = () => {
		this.#left = false;
		try {
			const kept = parseKeptLists(localStorage.getItem(this.#options.key), Date.now());
			if (kept) this.pending = kept;
			this.#tryRefused();
		} catch {
			// Storage off: changes live as long as the page.
		}
		const wake = () => {
			this.send();
			if (document.visibilityState !== 'visible') return;
			following.stir();
			void this.#read();
		};
		const following = follow(async () =>
			document.visibilityState === 'visible' && !this.failed ? this.#read() : false
		);
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		this.send();
		return () => {
			following.stop();
			clearTimeout(this.#retry);
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			// One that fails now stays on the device for the next visit.
			this.#left = true;
			this.send();
		};
	};

	/** Sends what waits right now. */
	send = () => {
		clearTimeout(this.#retry);
		this.#retryMs = RETRY_MIN_MS;
		void this.#flush();
	};

	/** `later` keeps the order of several added at once: milliseconds after now. */
	add(list: ListName, name: string, later = 0, details: ItemDetails = {}): string {
		const id = crypto.randomUUID();
		this.#change(id, { ...details, list, name: name.trim(), added: nowText(later) });
		return id;
	}

	set(item: MoveItem, fields: ItemDetails & { name?: string }) {
		this.#change(item.id, { ...fields, of: item.name });
	}

	tick(item: MoveItem, on: boolean) {
		this.#change(item.id, {
			of: item.name,
			tick: on ? { at: nowText() } : { at: null, ...(item.done_at ? { was: item.done_at } : {}) }
		});
	}

	remove(id: string) {
		this.#change(id, { remove: true });
	}

	#change(id: string, change: Partial<PendingItem>) {
		this.pending[id] = { ...this.pending[id], ...change, problem: undefined };
		this.#keep();
		this.send();
	}

	#tryRefused() {
		for (const waiting of Object.values(this.pending)) {
			if (waiting.problem) this.#again = true;
			delete waiting.problem;
		}
	}

	#keep() {
		try {
			if (this.count > 0)
				localStorage.setItem(
					this.#options.key,
					keepLists($state.snapshot(this.pending), Date.now())
				);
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
					this.#retry = setTimeout(() => void this.#flush(), this.#retryMs);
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
		for (const id of Object.keys(this.pending)) {
			if (!this.pending[id] || this.pending[id].problem) continue;
			const sent = $state.snapshot(this.pending[id]);
			const answer = await this.#post(changeOf(id, sent));
			if (!answer) return false;
			const now = this.pending[id];
			if (answer.problem) {
				if (now) now.problem = answer.problem;
			} else {
				if (!sent.remove && !this.items.some((item) => item.id === id))
					this.gone = sent.name ?? sent.of ?? null;
				const left = now && withoutSent($state.snapshot(now), sent);
				if (left) {
					this.pending[id] = left;
					this.#again = true;
				} else delete this.pending[id];
				// There is room again for what had none.
				if (sent.remove) this.#tryRefused();
			}
			this.#keep();
		}
		return true;
	}

	/** Null when the server could not be reached, or did not say what the lists are now. */
	async #post(change: ItemChange): Promise<{ problem?: ItemProblem } | null> {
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
				items?: MoveItem[] | null;
				undecided?: number | null;
				problem?: ItemProblem;
			};
			if (response.status === 422) return { problem: answer.problem ?? 'invalid' };
			if (!response.ok || !answer.items) return null;
			this.#version += 1;
			this.items = answer.items;
			this.undecided = answer.undecided ?? this.undecided;
			return {};
		} catch {
			return null;
		}
	}

	/**
	 * What the other member has done since, and whether that was anything. A
	 * failure says nothing: the next one tries again.
	 */
	async #read(): Promise<boolean> {
		if (this.#reading) return false;
		this.#reading = true;
		const version = this.#version;
		try {
			const response = await fetch(this.#options.url, {
				headers: { accept: 'application/json', 'if-none-match': this.#etag },
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			// Not modified (304) is not ok either.
			if (!response.ok) return false;
			const answer = (await response.json()) as {
				items: MoveItem[];
				undecided: number | null;
			};
			if (version !== this.#version || this.sending) return false;
			this.#etag = response.headers.get('etag') ?? '';
			this.items = answer.items;
			this.undecided = answer.undecided ?? this.undecided;
			return true;
		} catch {
			// No connection.
			return false;
		} finally {
			this.#reading = false;
		}
	}
}
