<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';

	let {
		score,
		/** What the figure counts to, when it is not yet the score. */
		shown = score,
		/** For a score that is met for the first time, not one that follows a slider. */
		slow = false
	}: { score: number; shown?: number; slow?: boolean } = $props();

	/**
	 * The figure counts to a new score and is never blank on the way: a dragged
	 * slider changes it many times a second. One point is a single step, on the
	 * next frame (1 ms, as a time of 0 from a function can divide by zero).
	 */
	const counted = Tween.of(() => shown, {
		duration: (from, to) => {
			const points = Math.abs(to - from);
			return prefersReducedMotion.current || points <= 1
				? 1
				: Math.min(points * 40, slow ? 1000 : 320);
		},
		easing: cubicOut
	});
</script>

<!-- Speech gets the score itself, not the figures counted through. -->
<span class="visually-hidden">{score}</span><span aria-hidden="true">
	{Math.round(counted.current)}
</span>
