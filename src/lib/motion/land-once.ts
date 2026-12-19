import type { Attachment } from 'svelte/attachments';

/** Stamps that have landed in this tab, so coming back to the feed does not replay them. */
const landed = new Set<string>();

/**
 * Lets a stamp land once (DESIGN.md, Motion): the first time it appears in
 * this tab it gets the `land` class; after that it is simply there.
 */
export function landOnce(key: string): Attachment<HTMLElement> {
	return (element) => {
		if (landed.has(key)) return;
		landed.add(key);
		element.classList.add('land');
	};
}
