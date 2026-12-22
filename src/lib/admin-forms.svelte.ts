import type { SubmitFunction } from '$app/forms';
import { tick } from 'svelte';
import { kept } from '#lib/optimistic/optimistic.svelte.ts';

/**
 * The forms on an admin page: one is sent at a time, its button is disabled
 * meanwhile (`pending`), and the keyboard's place is kept. Disabling a button
 * drops its focus, so it is given back when the answer comes; when the button
 * went away with what it removed, the answer (`data-answer`) gets it.
 */
export class AdminForms {
	/** The form whose request is running. */
	pending = $state<string | null>(null);

	submit(
		key: string,
		{
			reset = false,
			show = false
		}: {
			/** Empty the form after a save. */
			reset?: boolean;
			/** Always go to the answer: it stands away from the button. */
			show?: boolean;
		} = {}
	): SubmitFunction {
		return async (input) => {
			this.pending = key;
			const done = await kept({ reset })(input);
			return async (outcome) => {
				await done?.(outcome);
				this.pending = null;
				await tick();
				settle(input.submitter, show && outcome.result.type !== 'error');
			};
		};
	}
}

function settle(pressed: HTMLElement | null, show: boolean) {
	if (!show) {
		// Focus that has moved on by itself stays where it is.
		if (document.activeElement && document.activeElement !== document.body) return;
		if (pressed?.isConnected) return pressed.focus({ preventScroll: true });
	}
	const answer = document.querySelector<HTMLElement>('[data-answer]');
	if (!answer) return;
	answer.tabIndex = -1;
	answer.focus({ preventScroll: true });
	const { top, bottom } = answer.getBoundingClientRect();
	// The bars at the top and bottom of a phone's screen cover some of it.
	if (top < 120 || bottom > innerHeight - 100) answer.scrollIntoView({ block: 'center' });
}
