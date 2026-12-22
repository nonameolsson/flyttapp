/**
 * The mark of the open tab moves to the next one (DESIGN.md, Motion).
 *
 * Every tab draws its own mark, `::before`, which only shows on the open one,
 * so the row is right without this script. When another tab opens, its mark
 * starts where the old one was and travels to its own place.
 */
const MARK = '::before';
const OPEN = '[data-active], [aria-pressed="true"]';
const TRAVEL = { duration: 260, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };

export type MarkBox = { x: number; y: number; width: number };

/** The transform that puts the new tab's mark where the old one was, or null when they share a place. */
export function markStart(from: MarkBox, to: MarkBox): string | null {
	if (!from.width || !to.width) return null;
	const x = from.x - to.x;
	const y = from.y - to.y;
	if (Math.abs(x) < 1 && Math.abs(y) < 1) return null;
	return `translate(${x}px, ${y}px) scaleX(${from.width / to.width})`;
}

/** Where a tab's mark is on the screen now, also on its way; null when it has none here. */
function markBox(tab: HTMLElement): MarkBox | null {
	const mark = getComputedStyle(tab, MARK);
	const width = parseFloat(mark.width);
	const box = tab.getBoundingClientRect();
	if (!box.width || mark.content === 'none' || !width) return null;
	const moved = new DOMMatrixReadOnly(mark.transform === 'none' ? '' : mark.transform);
	return {
		// Every mark is centred on its tab.
		x: box.left + box.width / 2 + moved.m41,
		y: box.top + box.height / 2 + moved.m42,
		width: width * moved.a
	};
}

/** For the element that holds a row (or column) of tabs. */
export function travellingMark(row: HTMLElement) {
	const still = matchMedia('(prefers-reduced-motion: reduce)');
	let open = row.querySelector<HTMLElement>(OPEN);
	let travel: Animation | null = null;

	const observer = new MutationObserver(() => {
		const next = row.querySelector<HTMLElement>(OPEN);
		if (next === open) return;
		// Read before the old journey ends: a second tap sets off from where the mark is.
		const from = open?.isConnected && !still.matches ? markBox(open) : null;
		travel?.cancel();
		travel = null;
		open?.removeAttribute('data-arrived');
		open = next;
		const to = next && from && markBox(next);
		if (!to) return;
		// The tab's icon answers once (app.css).
		next.setAttribute('data-arrived', '');
		const transform = markStart(from, to);
		if (!transform) return;
		travel = next.animate([{ transform }, { transform: 'none' }], {
			...TRAVEL,
			pseudoElement: MARK
		});
	});
	observer.observe(row, {
		subtree: true,
		childList: true,
		attributeFilter: ['data-active', 'aria-pressed']
	});

	/** Or the icon would play again when a hidden row comes back. */
	const played = (event: AnimationEvent) => {
		if (event.target instanceof Element) {
			event.target.closest('[data-arrived]')?.removeAttribute('data-arrived');
		}
	};
	row.addEventListener('animationend', played);

	return () => {
		observer.disconnect();
		travel?.cancel();
		row.removeEventListener('animationend', played);
	};
}
