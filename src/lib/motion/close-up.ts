import { tick } from 'svelte';

const CLOSE_MS = 160;
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * Call right before items leave a list: those left on screen glide to their
 * new places instead of jumping there. Nothing waits for it, and under reduced
 * motion the list simply closes.
 */
export async function closeUp(selector: string) {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	// Only what is on screen, and what the gap can bring onto it.
	const before = new Map<Element, DOMRect>();
	for (const item of document.querySelectorAll(selector)) {
		const box = item.getBoundingClientRect();
		if (box.bottom > 0 && box.top < innerHeight * 2) before.set(item, box);
	}
	await tick();
	const moves: [Element, number, number][] = [];
	for (const [item, was] of before) {
		if (!item.isConnected) continue;
		const is = item.getBoundingClientRect();
		const [x, y] = [was.left - is.left, was.top - is.top];
		if (Math.abs(x) > 1 || Math.abs(y) > 1) moves.push([item, x, y]);
	}
	for (const [item, x, y] of moves) {
		item.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], {
			duration: CLOSE_MS,
			easing: EASE
		});
	}
}
