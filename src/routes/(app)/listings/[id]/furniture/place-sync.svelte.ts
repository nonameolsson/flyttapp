import type { Place } from '#lib/furniture.ts';

const RETRY_MS = 5_000;
const TIMEOUT_MS = 15_000;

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
	#sending = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#url: string;
	#plan: string;
	#ongone: () => void;

	constructor(url: string, plan: string, ongone: () => void) {
		this.#url = url;
		this.#plan = plan;
		this.#ongone = ongone;
	}

	put(furniture: string, place: Place | null) {
		this.#waiting.set(furniture, place);
		this.#count();
		void this.send();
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
				body: JSON.stringify({ plan: this.#plan, furniture, place }),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			}).then(
				(response) => (response.redirected ? 401 : response.status),
				() => 0
			);
			const refused = status === 409 || status === 422;
			if (status !== 204 && !refused) {
				this.failing = true;
				this.#timer = setTimeout(() => void this.send(), RETRY_MS);
				break;
			}
			this.failing = false;
			// A later move of the same piece came while this one was on its way.
			if (this.#waiting.get(furniture) === place) this.#waiting.delete(furniture);
			this.#count();
			if (refused) this.#ongone();
		}
		this.#sending = false;
	}
}
