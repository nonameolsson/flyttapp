import { deserialize } from '$app/forms';
import { SvelteSet } from 'svelte/reactivity';
import { reloadPage } from '#lib/instant/instant.ts';
import { saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Removing a note can be undone (spec 7.3): the note is hidden at once, and the
 * removal is sent when the time for undo has passed.
 */

export const UNDO_MS = 10_000;

type Removal = { noteId: string; listingId: string; action: string; body: FormData };

class NoteRemovals {
	/** Notes not to show: those waiting and those removed. */
	readonly hidden = new SvelteSet<string>();
	/** The one that can still be undone. */
	waiting = $state.raw<Removal | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;

	remove(removal: Removal) {
		this.send();
		this.hidden.add(removal.noteId);
		this.waiting = removal;
		this.#timer = setTimeout(() => this.send(), UNDO_MS);
	}

	/** Answers the note that came back. */
	undo(): string | null {
		const removal = this.waiting;
		if (!removal) return null;
		clearTimeout(this.#timer);
		this.waiting = null;
		this.hidden.delete(removal.noteId);
		return removal.noteId;
	}

	/** Sends the waiting removal now. */
	send() {
		const removal = this.waiting;
		if (!removal) return;
		clearTimeout(this.#timer);
		this.waiting = null;
		void this.#post(removal);
	}

	async #post({ noteId, action, body }: Removal) {
		try {
			const response = await fetch(action, {
				method: 'POST',
				body,
				headers: { 'x-sveltekit-action': 'true' },
				keepalive: true
			});
			if (deserialize(await response.text()).type !== 'success') throw new Error('not removed');
			await reloadPage();
		} catch {
			this.hidden.delete(noteId);
			saveFailure.show(m.note_remove_failed());
		}
	}
}

export const noteRemovals = new NoteRemovals();
