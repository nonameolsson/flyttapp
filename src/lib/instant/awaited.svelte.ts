/**
 * A tapped home whose page is late (spec 9, Instant pages): how the wait is
 * going, and a second try. SvelteKit would put its error page in place of the
 * list when the answer does not come, so the question is held here instead,
 * until the member tries again or goes back.
 */

/** After this long the wait is said to be long, and the member can ask again. */
export const LONG_WAIT_MS = 10_000;

export type Wait = 'loading' | 'slow' | 'failed';

/** A tap's question may fail before the tap itself is told of. */
const EARLY_MS = 1_000;

type Word = 'again' | 'over';

export class Awaited {
	/** The path of the home that is waited for, while what is known of it shows. */
	path = $state.raw<string | null>(null);
	wait = $state.raw<Wait>('loading');
	#timer: ReturnType<typeof setTimeout> | undefined;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing on the page reads it
	#listeners = new Set<{ path: string; tell: (word: Word) => void }>();
	/** Runs when the answer is here, before it is handed on. */
	#arrived: (() => Promise<void>) | null = null;
	/** The home that was tapped: it is waited for from here, and shown a moment later. */
	#expected: string | null = null;
	/** A page whose question has failed already. */
	#early: string | null = null;
	/** The answer, for the question that is asked again once `arrived` has run. */
	#handed: { path: string; response: Response } | null = null;

	expect(path: string) {
		this.#expected = path;
	}

	/** `arrived` is for a page that has to be opened anew when its answer is here. */
	start(path: string, arrived: (() => Promise<void>) | null = null) {
		this.#expected = path;
		this.path = path;
		this.#arrived = arrived;
		const failed = this.#early === path;
		this.#count();
		if (failed) this.#failed();
	}

	/** The answer that `arrived` ran for, once. */
	taken(path: string): Response | null {
		const handed = this.#handed;
		if (handed?.path !== path) return null;
		this.#handed = null;
		return handed.response;
	}

	/** Asks for the page again, past a question still on its way. */
	again() {
		if (!this.path) return;
		this.#count();
		this.#tell(this.path, 'again');
	}

	/** The page is here, or the member went elsewhere. */
	end() {
		const path = this.#expected;
		clearTimeout(this.#timer);
		this.#expected = this.path = this.#arrived = this.#early = this.#handed = null;
		if (path) this.#tell(path, 'over');
	}

	/**
	 * Asks for a page with `ask`. While the member waits for that page, a question
	 * that fails is held until `again()` or `end()`.
	 */
	async answer(path: string, ask: () => Promise<Response>): Promise<Response> {
		for (;;) {
			const word = this.#next(path);
			const answer = ask().then(
				(response) => ({ response, failed: response.status >= 500 }),
				(error: unknown) => ({ error, failed: true as const })
			);
			const first = await Promise.race([answer, word]);
			if (first === 'again') continue;
			const result = first === 'over' ? await answer : first;
			const hand = () => {
				if ('error' in result) throw result.error;
				return result.response;
			};
			if (!result.failed) {
				if (this.path === path && this.#arrived && 'response' in result) {
					this.#handed = { path, response: result.response.clone() };
					await this.#arrived();
				}
				return hand();
			}
			if (first === 'over') return hand();
			this.#early = path;
			if (this.#expected !== path) {
				await new Promise((resolve) => setTimeout(resolve, EARLY_MS));
				if (this.#expected !== path) return hand();
			}
			if (this.path === path) this.#failed();
			if ((await word) === 'over') return hand();
		}
	}

	#count() {
		clearTimeout(this.#timer);
		this.#early = null;
		this.wait = 'loading';
		this.#timer = setTimeout(() => (this.wait = 'slow'), LONG_WAIT_MS);
	}

	#failed() {
		clearTimeout(this.#timer);
		this.wait = 'failed';
	}

	#next(path: string): Promise<Word> {
		return new Promise((resolve) => this.#listeners.add({ path, tell: resolve }));
	}

	#tell(path: string, word: Word) {
		for (const listener of [...this.#listeners]) {
			if (listener.path !== path) continue;
			this.#listeners.delete(listener);
			listener.tell(word);
		}
	}
}
