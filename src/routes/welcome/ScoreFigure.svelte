<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';

	let { score }: { score: number } = $props();

	/**
	 * The figure counts to a new score and is never blank on the way: a dragged
	 * slider changes it many times a second. One point is a single step, on the
	 * next frame (1 ms, as a time of 0 from a function can divide by zero).
	 */
	const counted = Tween.of(() => score, {
		duration: (from, to) => {
			const points = Math.abs(to - from);
			return prefersReducedMotion.current || points <= 1 ? 1 : Math.min(points * 40, 320);
		},
		easing: cubicOut
	});
</script>

<!-- Speech gets the score itself, not the figures counted through. -->
<span class="visually-hidden">{score}</span><span aria-hidden="true">
	{Math.round(counted.current)}
</span>
