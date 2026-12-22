/** The page transition under way, if any (started in the (app) layout). */
let moving: ViewTransition | null = null;

/** Resolves once the page has come to rest: for heavy work that would make it stutter on its way in. */
export async function atRest(): Promise<void> {
	await moving?.finished.catch(() => {});
}

/** What holds still while a page moves, so a tap on it is meant. */
const STILL = '.app-header, .tab-bar, .section-nav';

/**
 * While a page moves, the browser gives every tap to the picture of it, not to
 * the page. A tap on the bars ends the move at once and then counts: going
 * straight back, or on to another tab, does not have to wait. Taps on the
 * moving page itself stay without effect.
 */
function passTapOn(event: MouseEvent) {
	const transition = moving;
	if (!transition || !event.isTrusted || event.target !== document.documentElement) return;
	const { clientX, clientY } = event;
	transition.skipTransition();
	void transition.finished
		.catch(() => {})
		.then(() => {
			const hit = document.elementFromPoint(clientX, clientY);
			if (hit?.closest(STILL)) hit.closest<HTMLElement>('a, button')?.click();
		});
}

export function pageMoves(transition: ViewTransition) {
	if (!moving) document.addEventListener('click', passTapOn);
	moving = transition;
	const rest = () => {
		if (moving !== transition) return;
		moving = null;
		document.removeEventListener('click', passTapOn);
	};
	transition.finished.then(rest, rest);
}
