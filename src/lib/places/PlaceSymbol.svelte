<script lang="ts">
	// The disc an own place has on the map (spec 7.8), beside its name elsewhere.
	import { PLACE_SYMBOLS } from '#lib/map/pin-image.ts';
	import type { PlaceCategory } from '#lib/supabase/database.types.ts';

	let { category }: { category: PlaceCategory } = $props();

	let path = $derived(
		category in PLACE_SYMBOLS ? PLACE_SYMBOLS[category as keyof typeof PLACE_SYMBOLS] : ''
	);
</script>

{#if path}
	<svg class="place-symbol" viewBox="0 0 24 24" aria-hidden="true">
		<circle cx="12" cy="12" r="12" />
		<path d={path} transform="translate(4.5 4.5) scale(0.625)" />
	</svg>
{/if}

<style>
	.place-symbol {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		vertical-align: -0.3em;
	}

	circle {
		fill: var(--color-accent);
	}

	path {
		fill: none;
		stroke: var(--color-surface);
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
