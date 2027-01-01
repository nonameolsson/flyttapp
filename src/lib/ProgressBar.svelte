<script lang="ts">
	// How far something has come, as a bar beside the words that say the same.
	let { done, total }: { done: number; total: number } = $props();
	let share = $derived(total > 0 ? Math.min(1, done / total) : 0);
</script>

<div class="bar" aria-hidden="true"><div style:width="{share * 100}%"></div></div>

<style>
	.bar {
		height: 0.5rem;
		overflow: hidden;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.bar div {
		height: 100%;
		background: var(--color-accent);
	}

	@media (forced-colors: active) {
		.bar div {
			forced-color-adjust: none;
			background: Highlight;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.bar div {
			transition: width 200ms ease-out;
		}
	}
</style>
