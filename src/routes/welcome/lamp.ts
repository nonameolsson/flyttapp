import type { Attachment } from 'svelte/attachments';

/** How much of the way to the pointer the light covers in 100 ms. */
const REACH = 0.45;

/**
 * The light on the shell leans towards a mouse and goes home when it leaves.
 * Put on the light's field; its first child is the light. Nothing runs while the
 * light is still, on a touch screen or under reduced motion.
 */
export const followsPointer: Attachment<HTMLElement> = (field) => {
	const light = field.firstElementChild as HTMLElement;
	const section = field.parentElement!;
	const allowed = matchMedia(
		'(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)'
	);
	const at = { x: 0, y: 0 };
	let goal = { x: 0, y: 0 };
	let frame = 0;
	let last = 0;

	function move(now: number) {
		const share = 1 - (1 - REACH) ** (Math.min(now - last, 100) / 100);
		last = now;
		at.x += (goal.x - at.x) * share;
		at.y += (goal.y - at.y) * share;
		light.style.translate = `${at.x.toFixed(1)}px ${at.y.toFixed(1)}px`;
		const there = Math.abs(goal.x - at.x) < 0.5 && Math.abs(goal.y - at.y) < 0.5;
		frame = there ? 0 : requestAnimationFrame(move);
	}

	function goTo(x: number, y: number) {
		goal = { x, y };
		if (frame) return;
		last = performance.now();
		frame = requestAnimationFrame(move);
	}

	function onmove(event: PointerEvent) {
		if (!allowed.matches || event.pointerType !== 'mouse') return;
		const box = field.getBoundingClientRect();
		const home = getComputedStyle(light);
		goTo(
			event.clientX - box.left - parseFloat(home.left),
			event.clientY - box.top - parseFloat(home.top)
		);
	}
	const onleave = () => goTo(0, 0);

	section.addEventListener('pointermove', onmove);
	section.addEventListener('pointerleave', onleave);
	return () => {
		cancelAnimationFrame(frame);
		section.removeEventListener('pointermove', onmove);
		section.removeEventListener('pointerleave', onleave);
	};
};
