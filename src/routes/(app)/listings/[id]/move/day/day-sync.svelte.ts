import {
	keepTicks,
	parseTicks,
	tickBody,
	withHere,
	withTicks,
	type DayPart,
	type DayState,
	type DayTask,
	type PendingTicks
} from '#lib/day-screen.ts';
import { follow } from '#lib/viewing/follow.ts';

type Options = {
	/** The page's own endpoint. */
	url: string;
	/** Where ticks that are not sent are kept on this phone. */
	key: string;
	day: DayState;
	/** When the page's data came from the server. */
	at: number;
	/** The last day the phone keeps them. */
	until: (day: DayState) => string;
};

/** No connection, signed out since, or the server could not do it. */
export type Trouble = 'offline' | 'signed_out' | 'server';
const troubleOf = ({ status }: Response): Trouble => (status === 401 ? 'signed_out' : 'server');

const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** A weak signal can leave a request hanging; past this it is tried again. */
const TIMEOUT_MS = 15_000;

/**
 * The ticks on moving day (issue #360), saved as the lists of the move are
 * (`list-sync.svelte.ts`): kept on the phone first, sent one at a time, and
 * dropped once the server has them. Without reception they wait.
 */
export class DaySync {
	day = $state.raw<DayState>()!;
	/** When the server last said how it stands. */
	heardAt = $state(0);
	pending = $state<PendingTicks>({});
	sending = $state(false);
	/** Why the last attempt did not go through, if it did not. */
	trouble = $state<Trouble | null>(null);

	#options: Options;
	#again = false;
	#left = false;
	#retryMs = RETRY_MIN_MS;
	#retry: ReturnType<typeof setTimeout> | undefined;
	/** Counts answers to saves, so an older read never replaces a newer save. */
	#version = 0;
	#reading = false;
	#etag = '';

	constructor(options: Options) {
		this.#options = options;
		this.day = options.day;
		this.heardAt = options.at;
	}

	get count(): number {
		return Object.keys(this.pending).length;
	}

	/** The tasks as the member sees them. */
	get tasks(): DayTask[] {
		return withTicks(this.day.tasks, this.pending);
	}

	/** The parts, with who is here as the member has ticked it. */
	get parts(): DayPart[] {
		return withHere(this.day.parts, this.pending);
	}

	/** The page was loaded again, as after a form. */
	loaded(day: DayState) {
		if (day === this.#options.day) return;
		this.#options.day = day;
		this.#version += 1;
		this.#heard(day);
	}

	#heard(day: DayState) {
		this.day = day;
		this.heardAt = Date.now();
	}

	start = () => {
		this.#left = false;
		try {
			this.pending = parseTicks(localStorage.getItem(this.#options.key));
		} catch {
			// Storage off: ticks live as long as the page.
		}
		const wake = () => {
			this.send();
			if (document.visibilityState !== 'visible') return;
			following.stir();
			void this.#read();
		};
		const following = follow(async () =>
			document.visibilityState === 'visible' && !(this.trouble && this.count > 0)
				? this.#read()
				: false
		);
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		this.send();
		return () => {
			following.stop();
			clearTimeout(this.#retry);
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			// One that fails now stays on the phone for the next visit.
			this.#left = true;
			this.send();
		};
	};

	send = () => {
		clearTimeout(this.#retry);
		this.#retryMs = RETRY_MIN_MS;
		void this.#flush();
	};

	/** `key` is a task's id, or `hereKey()` for a friend who has come. */
	tick(key: string, done: boolean) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, as text
		const now = new Date();
		this.pending[key] = { done, at: now.toISOString() };
		this.#keep();
		this.send();
	}

	#keep() {
		try {
			const text = keepTicks($state.snapshot(this.pending), this.#options.until(this.day));
			if (text) localStorage.setItem(this.#options.key, text);
			else localStorage.removeItem(this.#options.key);
		} catch {
			// Storage off or full: the ticks stay on the page and are still sent.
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
				this.trouble = await this.#sendAll();
				if (!this.trouble) {
					this.#retryMs = RETRY_MIN_MS;
					continue;
				}
				if (this.#left) return;
				this.#retry = setTimeout(() => void this.#flush(), this.#retryMs);
				this.#retryMs = Math.min(this.#retryMs * 2, RETRY_MAX_MS);
				return;
			} while (this.#again);
		} finally {
			this.sending = false;
		}
	}

	/** Every waiting tick once; what went wrong, when something did. */
	async #sendAll(): Promise<Trouble | null> {
		for (const id of Object.keys(this.pending)) {
			const sent = $state.snapshot(this.pending[id]);
			if (!sent) continue;
			try {
				const response = await fetch(this.#options.url, {
					method: 'POST',
					headers: { 'content-type': 'application/json', accept: 'application/json' },
					body: JSON.stringify(tickBody(id, sent)),
					// Signed out: the redirect to the sign-in page is not an answer.
					redirect: 'error',
					signal: AbortSignal.timeout(TIMEOUT_MS)
				});
				if (!response.ok) return troubleOf(response);
				const { day } = (await response.json()) as { day?: DayState | null };
				// Not this page's answer: nothing says that it was saved.
				if (day === undefined) return 'server';
				this.#version += 1;
				// Saved, but not read: what it became is asked for next.
				if (day) this.#heard(day);
				else
					this.day = {
						...this.day,
						tasks: withTicks(this.day.tasks, { [id]: sent }),
						parts: withHere(this.day.parts, { [id]: sent })
					};
			} catch {
				return 'offline';
			}
			// Changed again meanwhile: that one is sent too.
			if (this.pending[id]?.at === sent.at) delete this.pending[id];
			else this.#again = true;
			this.#keep();
		}
		return null;
	}

	/** What the other member has done since, and whether that was anything. */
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
			if (response.status === 304) {
				this.heardAt = Date.now();
				this.trouble = null;
				return false;
			}
			if (!response.ok) {
				this.trouble = troubleOf(response);
				return false;
			}
			const { day } = (await response.json()) as { day: DayState };
			if (version !== this.#version || this.sending) return false;
			this.trouble = null;
			this.#etag = response.headers.get('etag') ?? '';
			this.#heard(day);
			return true;
		} catch {
			// No connection: the page says from when it is.
			this.trouble = 'offline';
			return false;
		} finally {
			this.#reading = false;
		}
	}
}
