import { browser } from '$app/env';
import type { Place } from '#lib/furniture.ts';
import { saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
import { m } from '#lib/paraglide/messages.js';

const RETRY_MS = 5_000;
const TIMEOUT_MS = 15_000;
/** A page fetched while a move was on its way may show the old place. */
const LANDED_MS = 15_000;

/** One per drawing, kept after its page is left: a move made without reception is still sent. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const syncs = new Map<string, PlaceSync>();

export function placeSync(url: string, plan: string, mirrored: boolean): PlaceSync {
	// A mirrored drawing has other places, so what was sent for the other way round is not its own.
	const key = `${url} ${plan} ${mirrored}`;
	const known = syncs.get(key);
	if (known) return known;
	const sync = new PlaceSync(url, plan, mirrored);
	// On the server the module is shared by everyone.
	if (browser) syncs.set(key, sync);
	return sync;
}

if (browser) {
	addEventListener('online', () => {
		for (const sync of syncs.values()) void sync.send();
	});
	addEventListener('beforeunload', (event) => {
		if ([...syncs.values()].some((sync) => sync.unsent > 0)) event.preventDefault();
	});
}

/**
 * Sends each piece's latest place, one request at a time, and tries again until
 * it arrives. Only the last place of a piece matters, so earlier ones that were
 * not sent yet are dropped.
 */
export class PlaceSync {
	/** Waiting to be sent or without an answer yet. */
	unsent = $state(0);
	/** The last try did not arrive. */
	failing = $state(false);

	// Bookkeeping only: the page reads `unsent`.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#waiting = new Map<string, Place | null>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#landed = new Map<string, { place: Place | null; at: number }>();
	#sending = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#url: string;
	#plan: string;
	#mirrored: boolean;
	/** What the open page does when a piece is gone; null once it is left. */
	#page: { ongone: () => void } | null = null;

	constructor(url: string, plan: string, mirrored: boolean) {
		this.#url = url;
		this.#plan = plan;
		this.#mirrored = mirrored;
	}

	/** The page is open again: the moves that what it loaded may not know of. */
	open(ongone: () => void): Record<string, Place | null> {
		this.#page = { ongone };
		if (saveFailure.current?.text === m.fit_left_unsaved()) saveFailure.clear();
		const recent = [...this.#landed]
			.filter(([, { at }]) => Date.now() - at < LANDED_MS)
			.map(([id, { place }]) => [id, place] as const);
		return Object.fromEntries([...recent, ...this.#waiting]);
	}

	/** The page is left; from now on the app's slip says what did not arrive. */
	close() {
		this.#page = null;
		if (this.failing) saveFailure.show(m.fit_left_unsaved());
	}

	put(furniture: string, place: Place | null) {
		this.#waiting.set(furniture, place);
		this.#count();
		void this.send();
	}

	/** Waits until all is on the server; false when a try did not arrive. */
	async settled(): Promise<boolean> {
		while (this.unsent > 0 && !this.failing) await new Promise((look) => setTimeout(look, 100));
		return this.unsent === 0;
	}

	#count() {
		this.unsent = this.#waiting.size;
	}

	/** Sends what waits; also called when the connection is back. */
	async send() {
		if (this.#sending) return;
		this.#sending = true;
		clearTimeout(this.#timer);
		for (;;) {
			const next = this.#waiting.entries().next().value;
			if (!next) break;
			const [furniture, place] = next;
			const status = await fetch(this.#url, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					plan: this.#plan,
					furniture,
					place,
					mirrored: this.#mirrored
				}),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			}).then(
				(response) => (response.redirected ? 401 : response.status),
				() => 0
			);
			if (status === 401 && !this.#page) {
				// Signed out since: nobody is left to save it for.
				this.#waiting.clear();
				this.#count();
				this.failing = false;
				break;
			}
			const refused = status === 409 || status === 422;
			if (status !== 204 && !refused) {
				if (!this.failing && !this.#page) saveFailure.show(m.fit_left_unsaved());
				this.failing = true;
				this.#timer = setTimeout(() => void this.send(), RETRY_MS);
				break;
			}
			this.failing = false;
			this.#landed.set(furniture, { place, at: Date.now() });
			// A later move of the same piece came while this one was on its way.
			if (this.#waiting.get(furniture) === place) this.#waiting.delete(furniture);
			this.#count();
			if (this.unsent === 0 && saveFailure.current?.text === m.fit_left_unsaved()) {
				saveFailure.clear();
			}
			if (refused) {
				this.#landed.delete(furniture);
				if (this.#page) this.#page.ongone();
				else saveFailure.show(m.fit_gone());
			}
		}
		this.#sending = false;
	}
}
