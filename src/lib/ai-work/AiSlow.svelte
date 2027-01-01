<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Under a button that asks AI: says that it is still going once the wait is longer than usual.
	 * Always on the page, so that a screen reader hears it.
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

<p class="muted small" class:visually-hidden={!slow} role="status">{slow ? text : ''}</p>

<style>
	p {
		margin: 0;
	}
</style>
