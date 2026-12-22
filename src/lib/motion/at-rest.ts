/** The page transition under way, if any (started in the (app) layout). */
let moving: ViewTransition | null = null;
/** When its new page started to come in, or null before that. */
let since: number | null = null;

/** From here on the new page is so close to its place that a tap on it is meant. */
const SETTLED_MS = 170;

/** Resolves once the page has come to rest: for heavy work that would make it stutter on its way in. */
export async function atRest(): Promise<void> {
	await moving?.finished.catch(() => {});
}

/** What holds still while a page moves, so a tap on it is always meant. */
const STILL = '.app-header, .tab-bar, .section-nav';

function holdsStill(x: number, y: number): boolean {
	return [...document.querySelectorAll(STILL)].some((bar) => {
		const { left, right, top, bottom } = bar.getBoundingClientRect();
		return x >= left && x < right && y >= top && y < bottom;
	});
}

/**
 * While a page moves, the browser gives every tap to the picture of it, not to
 * the page. A tap on the bars, or on a page that is as good as in place, ends
 * the move at once and then counts: going straight back, on to another tab or
 * to the next home does not have to wait. An earlier tap on the moving page
 * was aimed at something else, or is half of a double tap: it does nothing.
 */
function passTapOn(event: MouseEvent) {
	const transition = moving;
	if (!transition || !event.isTrusted || event.target !== document.documentElement) return;
	const { clientX, clientY } = event;
	const settled = since !== null && performance.now() - since >= SETTLED_MS;
	if (!settled && !holdsStill(clientX, clientY)) return;
	transition.skipTransition();
	void transition.finished
		.catch(() => {})
		.then(() => {
			const hit = document
				.elementFromPoint(clientX, clientY)
				?.closest<HTMLElement>('a, button, summary, label, input, select, textarea');
			if (hit?.matches('input, select, textarea')) hit.focus();
			hit?.click();
		});
}

/** SvelteKit lets the browser paint before it acts on a tapped link: 100 ms, or more on a busy phone. */
const STARTING_MS = 300;
/** Links tapped since a page was last shown, and when the latest was. */
let taps = 0;
let tappedAt = 0;
/** The next page is settled but not shown yet: the browser takes a picture of the old one. */
let changing = false;
/** The link tapped meanwhile. */
let held: HTMLAnchorElement | null = null;

/**
 * A second navigation that starts while SvelteKit is changing the page would
 * be worked out from the page that is going away, and could leave the address
 * and the page apart. A tap in that moment waits until the page is there.
 */
function watchTap(event: MouseEvent) {
	const link = event.target instanceof Element && event.target.closest('a');
	if (!link) return;
	taps++;
	tappedAt = performance.now();
	if (!changing) return;
	event.preventDefault();
	event.stopPropagation();
	held = link;
}

/** Call once the app has started; stops when the returned function is called. */
export function watchTaps() {
	document.addEventListener('click', watchTap, true);
	return () => document.removeEventListener('click', watchTap, true);
}

/** Another link was tapped just before: its navigation is about to start, so this page must not wait for a transition. */
export function moreToCome(): boolean {
	return taps > 1 && performance.now() - tappedAt < STARTING_MS;
}

/** Call when a page has been shown. */
export function pageShown() {
	taps = 0;
}

export function pageMoves(transition: ViewTransition) {
	if (!moving) document.addEventListener('click', passTapOn);
	moving = transition;
	since = null;
	changing = true;
	const start = () => {
		if (moving === transition) since = performance.now();
	};
	const changed = () => {
		if (moving !== transition) return;
		changing = false;
		const link = held;
		held = null;
		if (link?.isConnected) link.click();
	};
	const rest = () => {
		if (moving !== transition) return;
		moving = null;
		document.removeEventListener('click', passTapOn);
	};
	transition.updateCallbackDone.then(changed, changed);
	transition.ready.then(start, () => {});
	transition.finished.then(rest, rest);
}
