import type { Attachment } from 'svelte/attachments';

/** A slip taller than this share of the screen stays in its place on the page instead of floating. */
export const MAX_SLIP_SHARE = 1 / 3;

/**
 * For the `.save-bar` slip: writes its real height to `--slip-height`, so a
 * field in focus stops above it whatever the text size, and marks a slip that
 * would cover too much of the screen with `data-tall` (see `src/app.css`).
 */
export const slipSize: Attachment<HTMLElement> = (node) => {
	const root = document.documentElement;
	const update = () => {
		const height = node.offsetHeight;
		root.style.setProperty('--slip-height', `${height}px`);
		node.toggleAttribute('data-tall', height > window.innerHeight * MAX_SLIP_SHARE);
	};
	const observer = new ResizeObserver(update);
	observer.observe(node, { box: 'border-box' });
	window.addEventListener('resize', update);
	return () => {
		observer.disconnect();
		window.removeEventListener('resize', update);
		root.style.removeProperty('--slip-height');
	};
};
