<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Under a button that asks AI: says that it is still going once the wait is longer than usual.
	 * Always on the page, so that a screen reader hears it, and its place is kept from the start of the
	 * wait, so that nothing moves when it comes.
	 */
	let {
		working,
		after = 8_000,
		text = m.ai_slow()
	}: { working: boolean; after?: number; text?: string } = $props();

	let slow = $state(false);
	$effect(() => {
		if (!working) return;
		const timer = setTimeout(() => (slow = true), after);
		return () => {
			clearTimeout(timer);
			slow = false;
		};
	});
</script>

<div class="muted small" class:visually-hidden={!working}>
	<p role="status">{slow ? text : ''}</p>
	{#if working}<p class="place" aria-hidden="true">{text}</p>{/if}
</div>

<style>
	div {
		display: grid;
	}

	p {
		grid-area: 1 / 1;
		margin: 0;
	}

	.place {
		visibility: hidden;
	}
</style>
