import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { TransitionConfig } from 'svelte/transition';

type Transition = (node: Element) => TransitionConfig;

const time = (duration: number) => (prefersReducedMotion.current ? 0 : duration);

/** A street sign is hung up: it turns down from its upper edge. */
export const hang: Transition = () => ({
	duration: time(420),
	easing: cubicOut,
	css: (t, u) => `transform-origin: top; transform: perspective(40rem) rotateX(${-85 * u}deg)`
});

/** A stamp lands on the tag, like `stamp-land` in app.css. */
export const land: Transition = () => ({
	duration: time(320),
	easing: cubicOut,
	css: (t, u) => `opacity: ${t}; transform: rotate(${-3 - 5 * u}deg) scale(${1 + 0.35 * u})`
});
