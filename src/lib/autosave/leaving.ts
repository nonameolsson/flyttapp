import { beforeNavigate } from '$app/navigation';
import { m } from '#lib/paraglide/messages.js';
import type { Autosave } from './autosave.svelte.ts';

/**
 * Call while a page with an autosaving form is set up: leaving it never loses a
 * change without a word. A field still being typed in is saved on the way out;
 * one the server would refuse, or a save that failed, is asked about first.
 */
export function saveOnLeaving(save: Autosave, isWrong: (fields: FormData) => boolean) {
	beforeNavigate((navigation) => {
		if (!save.unsaved) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave') return navigation.cancel();
		const fields = save.fields();
		const lost = save.status === 'failed' || (fields !== null && isWrong(fields));
		if (lost && !confirm(m.settings_leave_confirm())) return navigation.cancel();
		// Also when a field is wrong: the others are saved all the same.
		if (navigation.from) save.leave(navigation.from.url);
	});
}
