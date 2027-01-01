<script lang="ts">
	// A tapped home whose page is still on its way: what the list knows of it, over
	// the list and where the home's own page will have it. Phones only (spec 9).
	import type { Wait } from '#lib/instant/awaited.svelte.ts';
	import type { Glimpse } from '#lib/instant/glimpse.ts';
	import { formatNumber, listingName } from '#lib/listings/labels.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let { home, wait, onretry }: { home: Glimpse; wait: Wait; onretry: () => void } = $props();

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

<section class="glimpse" aria-busy={wait !== 'failed'}>
	<h1>{listingName(home)}</h1>
	{#if subtitle}<p class="subtitle muted">{subtitle}</p>{/if}
	{#if home.image}<div class="photo"><ListingPhoto src={home.image} first /></div>{/if}
	{#if facts.length > 0}
		<!-- The home's own key tag, whose score and the rest come with the page. -->
		<div class="tag-room">
			<div class="coupon tag">
				<div class="stub"><span class="stub-label">{m.listing_box_score()}</span></div>
				<div class="coupon-body">
					<dl class="fact-boxes">
						{#each facts as { label, value } (label)}
							<div class:missing={value === null}>
								<dt class="box-label">{label}</dt>
								<dd>{value === null ? m.listing_missing() : formatNumber(Number(value))}</dd>
							</div>
						{/each}
					</dl>
				</div>
			</div>
		</div>
	{/if}
	<div class="wait">
		<p class:muted={wait === 'loading'} role="status">
			{wait === 'failed'
				? m.home_glimpse_failed()
				: wait === 'slow'
					? m.home_glimpse_slow()
					: m.home_glimpse_loading()}
		</p>
		{#if wait !== 'loading'}
			<button type="button" onclick={onretry}>{m.error_retry()}</button>
		{/if}
	</div>
</section>

<style>
	.glimpse {
		position: fixed;
		inset: calc(var(--app-tabs-height) + 4px) 0 var(--tab-bar-height);
		/* Over the list and what floats on it, under the bars. */
		z-index: 9;
		overflow: hidden auto;
		overscroll-behavior: contain;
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

	.tag-room {
		container: tag / inline-size;
		margin-top: 1.25rem;
	}

	/* As on the home's page (src/routes/(app)/listings/[id]/+page.svelte). */
	.tag {
		--stub: 5.25rem;
		--hole-y: 3.35rem;
		min-height: 7rem;
	}

	.tag .stub {
		padding-top: 1.1rem;
	}

	.tag .coupon-body {
		padding: 0.7rem 0.85rem 0.6rem;
	}

	.tag .fact-boxes {
		margin-top: 0;
	}

	.tag .fact-boxes dd {
		font-size: 1.2rem;
	}

	.tag .fact-boxes .missing dd {
		font-size: 0.75rem;
		letter-spacing: 0.04em;
	}

	.tag .fact-boxes dt {
		white-space: normal;
	}

	.wait {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin-top: 1rem;
	}

	.wait p {
		margin: 0;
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
