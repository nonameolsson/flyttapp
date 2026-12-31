<script lang="ts">
	// The feed's slip for a question left open (spec 7.3): the member was sent off
	// to register interest and has not said how it went, which the listing page
	// only asks if they come back to that very page.
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { askedKey, isAsked } from '#lib/listings/queue-apply.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListingType } from '#lib/supabase/database.types.ts';

	let {
		listings,
		userId
	}: {
		/** The queue homes not yet applied for. */
		listings: { id: string; address: string | null; title: string | null; type: ListingType }[];
		userId: string;
	} = $props();

	let looked = $state(0);
	let open = $derived(
		looked === 0
			? []
			: listings.filter((listing) => isAsked(localStorage, askedKey(userId, listing.id)))
	);

	onMount(() => {
		// Also on the way back from the landlord's site, when the page was never left.
		const look = () => {
			if (document.hidden) return;
			try {
				if (localStorage) looked += 1;
			} catch {
				// Storage off: nothing was kept.
			}
		};
		look();
		document.addEventListener('visibilitychange', look);
		window.addEventListener('pageshow', look);
		return () => {
			document.removeEventListener('visibilitychange', look);
			window.removeEventListener('pageshow', look);
		};
	});
</script>

{#if open.length > 0}
	<section class="ask-slip" aria-label={m.queue_apply_asked()}>
		{#each open as listing (listing.id)}
			<p>
				{m.queue_ask_slip({ name: listingName(listing) })}
				<a class="tap" href={resolve('/(app)/listings/[id]', { id: listing.id })}>
					{m.queue_ask_slip_answer()}
				</a>
			</p>
		{/each}
	</section>
{/if}

<style>
	.ask-slip {
		margin-bottom: 0.75rem;
		padding: 0.25rem 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	p {
		margin: 0.4rem 0;
		overflow-wrap: anywhere;
	}

	a {
		font-weight: 700;
	}
</style>
