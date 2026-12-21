<script lang="ts">
	// The listings an answer names, as the feed's key tags (issue #156). They
	// repeat what the answer's text already says, so they are not read out on
	// their own when they appear.
	import { m } from '#lib/paraglide/messages.js';
	import {
		CARD_TIME_ZONE,
		cardItem,
		CARDS_SHOWN,
		type ListingBrief
	} from '#lib/listings/ask-cards.ts';
	import ListingTag from '#lib/listings/ListingTag.svelte';

	let { listings }: { listings: ListingBrief[] } = $props();

	const now = new Date();
	let all = $state(false);
	let cards = $derived(
		listings.flatMap((brief) => {
			const item = cardItem(brief);
			return item ? [{ item, note: noteOf(brief) }] : [];
		})
	);
	let shown = $derived(all ? cards : cards.slice(0, CARDS_SHOWN));

	function noteOf(brief: ListingBrief): string | undefined {
		if (brief.no_longer_advertised) return m.ask_card_removed();
		if (brief.not_interested) return m.ask_card_hidden();
		return undefined;
	}
</script>

{#if cards.length > 0}
	<div class="cards" aria-live="off">
		<ul aria-label={m.ask_cards()}>
			{#each shown as { item, note } (item.listing.id)}
				<ListingTag
					{item}
					{note}
					view="all"
					timeZone={CARD_TIME_ZONE}
					{now}
					alertThreshold={100}
					incomeMultiple={0}
					compact
					readOnly
				/>
			{/each}
		</ul>
		{#if cards.length > shown.length}
			<button type="button" class="link" onclick={() => (all = true)}>
				{m.ask_cards_more({ count: cards.length - shown.length })}
			</button>
		{/if}
	</div>
{/if}

<style>
	.cards {
		max-width: 40rem;
	}

	ul {
		list-style: none;
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
	}
</style>
