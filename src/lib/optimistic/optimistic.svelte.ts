import { tick } from 'svelte';
import { enhance, type SubmitFunction } from '$app/forms';
import { m } from '#lib/paraglide/messages.js';
import { fresh } from './fresh.ts';

type Layer<T> = { keys: readonly string[]; apply: (value: T) => T };

/** What the slip in the (app) layout says when a change was taken back. */
type Failure = {
	text: string;
	/** Sends the same change again. */
	retry?: () => void;
	/** What the change was about; a newer change to the same thing replaces the message. */
	keys?: readonly string[];
};
let failure = $state.raw<Failure | null>(null);
export const saveFailure = {
	get current() {
		return failure;
	},
	show(text: string, more: Omit<Failure, 'text'> = {}) {
		failure = { text, ...more };
	},
	clear() {
		failure = null;
	}
};

/** How long after a change a tap counts as the same tap. */
const SAME_TAP_MS = 400;
let changedAt = -Infinity;

/**
 * True just after a change was shown. A change now lands under the finger that
 * made it: Save turns into "We applied" on the spot, and the next tag slides
 * up under Hide, so the second half of a double tap must not press them.
 */
export function sameTap(): boolean {
	return performance.now() - changedAt < SAME_TAP_MS;
}

type SubmitOptions<T> = {
	/** What the change is about (a listing's id); a bulk change has several. */
	key: string | readonly string[];
	/** The change, as the page should show it; null shows nothing until the answer. */
	change: (formData: FormData) => ((value: T) => T) | null;
	/** Runs at the tap, before the page changes. */
	onstart?: () => void;
	/**
	 * Runs when earlier changes to the same thing have been answered, right
	 * before this one is sent. Return false to not send it after all.
	 */
	before?: (formData: FormData) => boolean | void;
	onsaved?: (data: Record<string, unknown> | undefined) => void;
	onfailed?: () => void;
	/** What the slip says when the change is taken back; null when the page says it itself. */
	failed?: (() => string) | null;
	/**
	 * The slip also offers to send the change again. For a change that is only
	 * its form's fields, not one whose input goes back into the form.
	 */
	retry?: boolean;
	/**
	 * Gets the saved data onto the page and then calls `done`, for a page that
	 * must not reload through SvelteKit (its error page would replace it).
	 */
	reload?: (done: () => void) => void;
	/** Another handler that also follows the request, such as an Autosave's. */
	with?: SubmitFunction;
};

/** Sends the fields of an earlier form again; the form itself may be gone from the page. */
export function resend(action: URL, fields: [string, string][], submit: SubmitFunction) {
	const form = document.createElement('form');
	form.method = 'POST';
	form.action = action.href;
	form.hidden = true;
	for (const [name, value] of fields) {
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = name;
		input.value = value;
		form.append(input);
	}
	document.body.append(form);
	enhance(form, submit);
	form.requestSubmit();
	form.remove();
}

/**
 * Shows a change at the tap and saves it in the background (spec 7.3).
 *
 * The server's data is never edited: a change is a layer over it, applied by
 * `over()` when the page reads the data. The layer goes when data loaded after
 * the save is on the page, or at once when the save fails, which puts the page
 * back as it was and says so. Changes to the same thing are sent one at a time
 * in the order they were made, so a quick undo never overtakes its save.
 *
 * Not for a change whose outcome the member must be sure of (revoking a link,
 * deleting an account) or that the browser cannot work out.
 *
 * Use: `<form use:enhance={changes.submit({ key, change })}>` and read the data
 * through `changes.over(key, value)`.
 */
export class Optimistic<T> {
	#layers = $state.raw<readonly Layer<T>[]>([]);
	// Bookkeeping only: nothing on a page reads it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#last = new Map<string, Promise<void>>();

	/** A value from the server with the unsaved changes on top; the same value when there are none. */
	over(key: string, value: T): T {
		for (const layer of this.#layers) {
			if (layer.keys.includes(key)) value = layer.apply(value);
		}
		return value;
	}

	/** Whether anything is waiting to be saved or reloaded for a key. */
	has(key: string): boolean {
		return this.#layers.some((layer) => layer.keys.includes(key));
	}

	#drop(layer: Layer<T>) {
		this.#layers = this.#layers.filter((other) => other !== layer);
	}

	submit(options: SubmitOptions<T>): SubmitFunction {
		return async (input) => {
			const keys = typeof options.key === 'string' ? [options.key] : [...options.key];
			// Read before `before` may change them.
			const fields = [...input.formData].filter(
				(field): field is [string, string] => typeof field[1] === 'string'
			);
			// An old "Try again" must not undo what the member has done since.
			if (failure?.keys?.some((key) => keys.includes(key))) failure = null;
			options.onstart?.();
			const layer: Layer<T> = { keys, apply: options.change(input.formData) ?? ((v) => v) };
			this.#layers = [...this.#layers, layer];
			changedAt = performance.now();
			const follow = options.with?.(input);

			const earlier = keys.map((key) => this.#last.get(key)).filter((p) => p !== undefined);
			let done = () => {};
			const answered = new Promise<void>((resolve) => (done = resolve));
			for (const key of keys) this.#last.set(key, answered);
			void answered.then(() => {
				for (const key of keys) if (this.#last.get(key) === answered) this.#last.delete(key);
			});
			if (earlier.length > 0) await Promise.all(earlier);

			if (options.before?.(input.formData) === false) {
				input.cancel();
				this.#drop(layer);
				done();
				return;
			}
			const answer = await follow;

			return async (outcome) => {
				const { result } = outcome;
				if (result.type === 'success') {
					options.onsaved?.(result.data);
					done();
					await answer?.(outcome);
					// Not awaited: nothing on the page waits for the reload.
					void (options.reload ?? fresh)(() => this.#drop(layer));
					return;
				}
				// A later change to the same thing decides what the page shows and says.
				const replaced = this.#layers.some(
					(other) =>
						other !== layer &&
						this.#layers.indexOf(other) > this.#layers.indexOf(layer) &&
						keys.every((key) => other.keys.includes(key))
				);
				this.#drop(layer);
				if (!replaced && result.type !== 'redirect') {
					options.onfailed?.();
					if (options.failed !== null) {
						const retry = () => resend(input.action, fields, this.submit(options));
						saveFailure.show(
							options.failed?.() ?? m.save_failed(),
							options.retry ? { retry, keys } : { keys }
						);
					}
				}
				done();
				// Signed out meanwhile: on to the login page.
				if (answer) await answer(outcome);
				else if (result.type === 'redirect') await outcome.update();
			};
		};
	}
}

/** Moves keyboard focus on when the pressed button was replaced; never takes it from elsewhere. */
export async function refocus(find: () => HTMLElement | null | undefined) {
	await tick();
	if (document.activeElement && document.activeElement !== document.body) return;
	find()?.focus({ preventScroll: true });
}

/**
 * Asks before a form is sent. `use:enhance` ignores a prevented submit event,
 * so an `onsubmit` that asks would send the form whatever the answer was.
 */
export function confirmed(question: () => string, submit?: SubmitFunction): SubmitFunction {
	return (input) => {
		if (!confirm(question())) return input.cancel();
		return submit?.(input);
	};
}

/**
 * For a form that waits for the server. When the request gets no usable answer
 * (no reception), `update()` would replace the whole page with the error page
 * and drop what was typed; this keeps the page and says so in the slip.
 */
export function kept({
	reset = true,
	navigate = true,
	lost = m.form_not_sent,
	settled,
	after
}: {
	/** Empty the form after a save. */
	reset?: boolean;
	/** False keeps the address, when what follows the `?` holds the member's choices. */
	navigate?: boolean;
	/** What the slip says when there was no answer. */
	lost?: () => string;
	/** Runs whatever happened, also without an answer: a button that was off comes on again. */
	settled?: () => void;
	/** Runs when the page shows the answer, with what a refusal said. */
	after?: (type: 'success' | 'redirect' | 'failure', refusal?: Record<string, unknown>) => void;
} = {}): SubmitFunction {
	return () => {
		saveFailure.clear();
		return async ({ result, update }) => {
			if (result.type === 'error') {
				saveFailure.show(lost());
				settled?.();
				return;
			}
			await update({ reset, navigate });
			settled?.();
			if (result.type === 'failure') after?.(result.type, result.data);
			else after?.(result.type);
		};
	};
}
