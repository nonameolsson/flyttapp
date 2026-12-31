import type { Attachment } from 'svelte/attachments';

interface Arrival {
	/** The things below the screen have been put away, waiting to be scrolled to. */
	onwait?: () => void;
	/** The first of them has come into view. */
	onarrive?: () => void;
}

/**
 * Lets things below the screen arrive when they are scrolled to, once (DESIGN.md,
 * Motion). Each match gets the class `awaiting`, and `arrived` in its place when it
 * comes into view, with `--wait` for its turn among those that come at the same
 * time; the page's own styles say what happens. What is in view already, or above
 * it, is left alone, so nothing that has been seen disappears.
 */
export function arrive(
	selector: string,
	step: number,
	{ onwait, onarrive }: Arrival = {}
): Attachment<HTMLElement> {
	return (root) => {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const waiting = [...root.querySelectorAll<HTMLElement>(selector)].filter(
			(element) => element.getBoundingClientRect().top >= innerHeight
		);
		if (waiting.length === 0) return;

		for (const element of waiting) element.classList.add('awaiting');
		onwait?.();

		let first = true;
		const observer = new IntersectionObserver(
			(entries) => {
				const here = entries.filter((entry) => entry.isIntersecting);
				here.forEach(({ target }, turn) => {
					observer.unobserve(target);
					(target as HTMLElement).style.setProperty('--wait', `${turn * step}ms`);
					target.classList.replace('awaiting', 'arrived');
				});
				if (first && here.length > 0) {
					first = false;
					onarrive?.();
				}
			},
			// As soon as its upper edge is on the screen, so that nobody scrolls past empty
			// paper. What is already above it (a jump, or Back) counts as seen too.
			{ rootMargin: '1000000px 0px -4% 0px' }
		);
		for (const element of waiting) observer.observe(element);
		return () => observer.disconnect();
	};
}
