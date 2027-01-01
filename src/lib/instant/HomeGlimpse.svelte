<script lang="ts">
	// A tapped home whose page is still on its way: what the list knows of it, over
	// the list and where the home's own page will have it. Phones only (spec 9).
	import type { Glimpse } from '#lib/instant/glimpse.ts';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let { home }: { home: Glimpse } = $props();

	let facts = $derived(
		[
			{ label: m.listing_box_rent(), value: home.rent },
			{ label: m.listing_field_rooms(), value: home.rooms },
			{ label: m.listing_box_size(), value: home.size }
		].filter((fact) => fact.value !== undefined)
	);
	let subtitle = $derived(
		[home.title && home.address ? home.title : null, home.area].filter(Boolean).join(' · ')
	);
</script>

<section class="glimpse" aria-busy="true">
	<h1>{listingName(home)}</h1>
	{#if subtitle}<p class="subtitle muted">{subtitle}</p>{/if}
	{#if home.image}<div class="photo"><ListingPhoto src={home.image} first /></div>{/if}
	<dl>
		{#each facts as { label, value } (label)}
			<div>
				<dt>{label}</dt>
				<dd>{value === null ? m.listing_missing() : formatNumber(Number(value))}</dd>
			</div>
		{/each}
	</dl>
	<p class="muted small" role="status">{m.home_glimpse_loading()}</p>
</section>

<style>
	.glimpse {
		position: fixed;
		inset: calc(var(--app-tabs-height) + 4px) 0 var(--tab-bar-height);
		/* Over the list and what floats on it, under the bars. */
		z-index: 9;
		overflow: hidden;
		padding: 1rem max(0.75rem, env(safe-area-inset-right)) 1rem
			max(0.75rem, env(safe-area-inset-left));
		background: var(--color-bg);
	}

	h1 {
		margin: 0.35rem 0 0.15rem;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.subtitle {
		margin: 0;
	}

	.photo {
		/* As the strip of photos on the home's page. */
		height: clamp(6.5rem, 34svh - 8rem, 13rem);
		margin-top: 1.25rem;
	}

	.photo :global(img) {
		display: block;
		height: 100%;
		max-width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
	}

	dl {
		display: flex;
		margin: 1rem 0;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	dl > div {
		flex: 1;
		padding: 0.6rem 0.75rem;
	}

	dl > div + div {
		border-left: 1px solid var(--color-border);
	}

	dt {
		font-size: 0.8rem;
		color: var(--color-muted);
	}

	dd {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 700;
	}

	@media (prefers-reduced-motion: no-preference) {
		.glimpse {
			animation: glimpse-in 280ms cubic-bezier(0.32, 0.72, 0, 1) both;
		}
	}

	@keyframes glimpse-in {
		from {
			transform: translateX(100%);
		}
	}
</style>
