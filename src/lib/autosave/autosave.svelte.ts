import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { m } from '#lib/paraglide/messages.js';
import { resend, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'invalid' | 'failed';

type Options = {
	/** Reload the page's data after a save. Default true. */
	refresh?: boolean;
	/**
	 * Runs on every answer before the default handling. Return true when it has
	 * handled the answer itself (for example by reloading the page).
	 */
	onResult?: (result: ActionResult) => boolean | void | Promise<boolean | void>;
	/**
	 * Also say a save that did not reach the server in the slip above the tabs:
	 * for a form so long that its own status line can be out of sight.
	 */
	slip?: boolean;
};

/** A save without an answer for this long has failed: no reception, most often. */
const ANSWER_MS = 20_000;

/** Fields that never save on their own: passwords, and anything marked so. */
function skips(target: EventTarget | null): boolean {
	return (
		!(target instanceof HTMLElement) ||
		(target instanceof HTMLInputElement && target.type === 'password') ||
		target.closest('[data-autosave="off"]') !== null
	);
}

/** Whether an element can be read where the page stands, not behind the bars at its edges. */
function inView(element: Element | null): boolean {
	const box = element?.getBoundingClientRect();
	if (!element || !box?.width) return false;
	const at = document.elementFromPoint(box.left + 2, box.top + box.height / 2);
	return at !== null && element.contains(at);
}

function formOf(target: EventTarget | null): HTMLFormElement | null {
	return target instanceof HTMLInputElement ||
		target instanceof HTMLSelectElement ||
		target instanceof HTMLTextAreaElement
		? target.form
		: null;
}

type Fields = [string, string][];

/** Which form a save came from: a page can have several, told apart by what each is about. */
function formKey(action: URL, fields: Fields): string {
	const about = fields.filter(([name]) => ['id', 'member', 'item'].includes(name));
	return [action.pathname + action.search, ...about.map((field) => field.join('='))].join(' ');
}

/**
 * Follows a save whose page has been left. Nobody sees that page's own line any
 * more, so a save that failed is said in the slip, which can send it again.
 */
function followLate(action: URL, fields: Fields): SubmitFunction {
	return () =>
		({ result }) =>
			sayLate(result, action, fields);
}

function sayLate(result: ActionResult | null, action: URL, fields: Fields) {
	// A field the server refused was asked about before the page was left.
	const failed =
		result === null ||
		result.type === 'error' ||
		(result.type === 'failure' && result.status >= 500);
	if (!failed) return;
	saveFailure.show(m.autosave_failed(), {
		keys: [formKey(action, fields)],
		retry: () => {
			saveFailure.clear();
			resend(action, fields, followLate(action, fields));
		}
	});
}

function textFields(data: FormData): Fields {
	return [...data].filter((field): field is [string, string] => typeof field[1] === 'string');
}

/**
 * Saves a form whenever one of its fields is committed, without a save button.
 *
 * A field commits on `change`: when a select, checkbox, date or slider is set,
 * and when a text field is left. Typing never saves half a word, and a field
 * still being typed in is saved when the app goes to the background. One save
 * runs at a time; a change during a save is sent once it finishes.
 *
 * A successful answer is not applied with `applyAction`, because SvelteKit then
 * moves focus to the page and would pull the keyboard out of the field the user
 * has moved on to. Read `answer` instead of the `form` prop for the latest
 * answer (null after a success).
 *
 * Use: `<form use:enhance={save.submit} {@attach save.form}>`.
 */
export class Autosave {
	status = $state<SaveStatus>('idle');
	/** The latest answer's data, or undefined before the first save in this visit. */
	answer = $state<Record<string, unknown> | null | undefined>(undefined);
	/** True for a few seconds after a save, for a confirmation that then rests. */
	fresh = $state(false);

	#typing = $state(false);
	#form: HTMLFormElement | null = null;
	#running = false;
	#queued = false;
	/** What was left unsent when the page was left, sent once the running save is answered. */
	#last: (() => void) | undefined;
	/** The page is being left, though the address may not have changed yet. */
	#left = false;
	#freshTimer: ReturnType<typeof setTimeout> | undefined;
	#options: Options;
	#seen = new WeakSet<Event>();
	/** The field changed last, where the keyboard goes back to after "try again". */
	#changed: HTMLElement | null = null;
	/** The slip this form's failure put up, so only that one is taken down. */
	#slip: typeof saveFailure.current = null;
	/** Sees the form's own line leave the screen while its failure still holds. */
	#watched: IntersectionObserver | undefined;

	constructor(options: Options = {}) {
		this.#options = options;
	}

	/** A change the server has not accepted yet: being typed, saving, or rejected. */
	get unsaved(): boolean {
		return (
			this.#typing ||
			this.status === 'saving' ||
			this.status === 'invalid' ||
			this.status === 'failed'
		);
	}

	/** Attach to the form: it saves on its own from now on. */
	form = (node: HTMLFormElement) => {
		this.#form = node;
		return this.watch(node);
	};

	/**
	 * Attach to an element around fields that sit outside the form and join it
	 * with `form="…"` (the form itself also needs `form`).
	 */
	watch = (node: HTMLElement) => {
		const ours = (event: Event) => {
			if (this.#seen.has(event) || skips(event.target)) return false;
			if (!this.#form || formOf(event.target) !== this.#form) return false;
			this.#seen.add(event);
			return true;
		};
		const onInput = (event: Event) => {
			if (ours(event)) this.#typing = true;
		};
		const onChange = (event: Event) => {
			if (!ours(event)) return;
			this.#changed = event.target as HTMLElement;
			this.save();
		};
		// The keyboard may still be up when the app is switched away: keep what was typed.
		const onHide = () => {
			if (document.visibilityState === 'hidden' && this.#typing && !this.#running) this.save();
		};
		node.addEventListener('input', onInput);
		node.addEventListener('change', onChange);
		document.addEventListener('visibilitychange', onHide);
		return () => {
			node.removeEventListener('input', onInput);
			node.removeEventListener('change', onChange);
			document.removeEventListener('visibilitychange', onHide);
			clearTimeout(this.#freshTimer);
			// Without its form the change cannot be sent again; what the slip says still holds.
			const lost = this.#options.slip && this.status === 'failed';
			if (this.#clearSlip() || lost) saveFailure.show(m.autosave_failed_left());
		};
	};

	/** Waits while the form's own line, which says the same, is in view. */
	async #showSlip() {
		if (!this.#options.slip) return;
		// The line says it first once the page has been updated.
		await tick();
		if (this.status !== 'failed' || !this.#form?.isConnected) return;
		const line = this.#form.querySelector('.save-status');
		if (!line || !inView(line)) return this.#putUpSlip();
		// It can still leave: scrolled away, or pushed down by something that unfolds.
		this.#watched?.disconnect();
		this.#watched = new IntersectionObserver(([entry]) => {
			if (entry.isIntersecting) return;
			this.#watched?.disconnect();
			if (this.status === 'failed') this.#putUpSlip();
		});
		this.#watched.observe(line);
	}

	#putUpSlip() {
		saveFailure.show(m.autosave_failed(), { retry: () => this.#retry() });
		this.#slip = saveFailure.current;
	}

	/**
	 * Sends again from the slip. The pressed button goes with the slip, so with a
	 * keyboard the field takes over; after a tap it would bring up the phone's keys.
	 */
	#retry() {
		const byKeyboard = document.activeElement?.matches(':focus-visible') ?? false;
		this.save();
		if (byKeyboard) this.#changed?.focus();
	}

	/** Takes down this form's own slip; true when it was still up. */
	#clearSlip(): boolean {
		this.#watched?.disconnect();
		const up = this.#slip !== null && saveFailure.current === this.#slip;
		if (up) saveFailure.clear();
		this.#slip = null;
		return up;
	}

	/** Sends the form now, or right after the save that is running. */
	save() {
		if (!this.#form) return;
		if (this.#running) {
			this.#queued = true;
			return;
		}
		this.#form.requestSubmit();
	}

	/** The form's fields as they are now, or null before it is on the page. */
	fields(): FormData | null {
		return this.#form && new FormData(this.#form);
	}

	/**
	 * The page is being left: sends what is typed and not yet sent. It goes on
	 * its own, since the form is about to be taken away. `from` is the page's
	 * address: after Back the browser already shows the next one. See `leaving.ts`.
	 */
	leave(from: URL) {
		this.#left = true;
		if (!this.#form || !(this.#typing || this.#queued)) return;
		// Only passed on: nothing on a page reads it.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const action = new URL(this.#form.getAttribute('action') ?? '', from);
		const fields = textFields(new FormData(this.#form));
		this.#typing = false;
		this.#queued = false;
		const send = () => resend(action, fields, followLate(action, fields));
		if (this.#running) this.#last = send;
		else send();
	}

	/** Sends what `leave()` kept back; true when there was something. */
	#sendLast(): boolean {
		const send = this.#last;
		if (!send) return false;
		this.#last = undefined;
		this.status = 'idle';
		send();
		return true;
	}

	/** For `use:enhance`. */
	submit: SubmitFunction = ({ formElement, controller, action, formData }) => {
		this.#form ??= formElement;
		this.#running = true;
		this.#left = false;
		this.#typing = false;
		this.status = 'saving';
		this.fresh = false;
		this.#clearSlip();
		const path = location.pathname;
		const fields = textFields(formData);
		// An old "Try again" must not undo what is saved now; another form's still holds.
		if (saveFailure.current?.keys?.includes(formKey(action, fields))) saveFailure.clear();
		// An aborted request gives no answer to act on, so say here that it failed.
		// Trying again sends the whole form, with what was changed meanwhile.
		const giveUp = setTimeout(() => {
			controller.abort();
			this.#running = false;
			this.#queued = false;
			if (this.#sendLast()) return;
			this.status = 'failed';
			if (this.#left || location.pathname !== path) sayLate(null, action, fields);
			else void this.#showSlip();
		}, ANSWER_MS);

		return async ({ result, update }) => {
			clearTimeout(giveUp);
			this.#running = false;
			if (this.#sendLast()) return;
			// The user has moved to another page: don't pull them back with the answer.
			if (this.#left || location.pathname !== path) {
				// A page that does not ask before it is left says here that a field was refused.
				if (this.#options.slip && result.type === 'failure' && result.status < 500) {
					saveFailure.show(m.autosave_failed_left());
				} else sayLate(result, action, fields);
				return;
			}

			const handled = await this.#options.onResult?.(result);
			if (!handled) {
				if (result.type === 'success') {
					this.answer = null;
					this.status = 'saved';
					this.fresh = true;
					clearTimeout(this.#freshTimer);
					this.#freshTimer = setTimeout(() => (this.fresh = false), 3000);
					// A queued save reloads after itself; reloading now could reset fields mid-edit.
					if (!this.#queued && (this.#options.refresh ?? true)) await refreshAll();
				} else if (result.type === 'failure') {
					this.answer = result.data ?? null;
					this.status = result.status < 500 ? 'invalid' : 'failed';
					if (this.status === 'failed') void this.#showSlip();
				} else if (result.type === 'redirect') {
					await update();
				} else {
					this.status = 'failed';
					void this.#showSlip();
				}
			}

			if (this.#queued) {
				this.#queued = false;
				this.save();
			}
		};
	};
}
