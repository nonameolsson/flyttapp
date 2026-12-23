import { onDestroy } from 'svelte';

/** How long a removal can be undone. */
export const UNDO_MS = 10_000;

/**
 * What was just removed on the viewing or inspection page and can still be
 * brought back. A photo cannot be put back once it is gone from the server, so
 * `commit` runs only when the undo has passed, something else is removed or the
 * page is left. Make it while a component is set up.
 */
export class Removal<T> {
	/** What can be brought back, if anything. */
	what = $state.raw<T | null>(null);
	/** The pointer or the focus is on the slip: the time waits. */
	held = $state(false);
	/** A removal did not reach the server, so what was removed is back. */
	stayed = $state(false);

	#commit: (what: T) => void | Promise<boolean>;

	constructor(commit: (what: T) => void | Promise<boolean>) {
		this.#commit = commit;
		$effect(() => {
			if (this.what === null || this.held) return;
			const timer = setTimeout(this.settle, UNDO_MS);
			return () => clearTimeout(timer);
		});
		onDestroy(() => this.settle());
	}

	/** It can no longer be undone. */
	settle = () => {
		const last = this.what;
		this.what = null;
		if (last === null) return;
		void Promise.resolve(this.#commit(last)).then((done) => {
			if (done === false) this.stayed = true;
		});
	};

	/** The one before is settled first: only the last removal can be undone. */
	start(what: T) {
		this.settle();
		this.stayed = false;
		this.what = what;
		this.held = false;
	}

	/** Takes it back, for the page to put where it was. */
	take(): T | null {
		const last = this.what;
		this.what = null;
		return last;
	}
}

/** After a photo is brought back: on its tile, so the member stays where they were. */
export function focusPhoto(root: HTMLElement | undefined, id: string, otherwise?: HTMLElement) {
	const tile = root?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
	(tile ?? otherwise)?.focus({ preventScroll: true });
}
