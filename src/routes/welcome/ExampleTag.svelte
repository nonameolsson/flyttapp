<script lang="ts">
	import { distanceText, formatNumber, typeLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ScoredListing } from '#lib/scoring.ts';
	import type { ExampleHome } from '#lib/visitor.ts';
	import ScoreFigure from './ScoreFigure.svelte';
	import { land } from './transitions.ts';

	/** The score a new member is alerted from (spec 7.4), which the feed stamps. */
	const STRONG = 70;

	let { home, result, roomsMin }: { home: ExampleHome; result: ScoredListing; roomsMin: number } =
		$props();

	const fewRooms = $derived(home.rooms < roomsMin);
</script>

<!-- A key tag as in the feed (ListingTag.svelte), with nothing to press. -->
<div class="coupon">
	<div class="stub">
		<span class="stub-label">{m.listing_box_score()}</span>
		<span class="stub-score"><ScoreFigure score={result.score} /></span>
	</div>
	<div class="coupon-body">
		<h3 class="coupon-heading"><span class="coupon-title">{home.address}</span></h3>
		<p class="coupon-meta">{typeLabel[home.type]()} · {distanceText(home.km)}</p>
		<dl class="fact-boxes">
			<div>
				<dt class="box-label">{m.listing_box_rent()}</dt>
				<dd>{formatNumber(home.rent)}</dd>
			</div>
			<div>
				<dt class="box-label">{m.listing_field_rooms()}</dt>
				<dd>{home.rooms}</dd>
			</div>
			<div>
				<dt class="box-label">{m.listing_box_size()}</dt>
				<dd>{home.size}</dd>
			</div>
		</dl>
		<div class="stamps">
			{#if result.overBudget}<span class="stamp" in:land>{m.listing_over_budget()}</span>{/if}
			{#if fewRooms}<span class="stamp" in:land>{m.welcome_few_rooms()}</span>{/if}
			<!-- One verdict: "good match" beside a warning would take it back. -->
			{#if result.score >= STRONG && !result.overBudget && !fewRooms}
				<span class="stamp good" in:land>{m.listing_strong_match()}</span>
			{/if}
			{#if home.daysOld === 0}<span class="stamp new">{m.listing_new()}</span>{/if}
		</div>
	</div>
</div>

<style>
	/* The feed's title is a link laid over the whole tag; here it is a sign. */
	.coupon-title::after {
		content: none;
	}

	.coupon-title:hover {
		text-decoration: none;
	}

	.coupon {
		height: 100%;
		color: var(--color-text);
	}

	.stamps {
		min-height: 1.9rem;
	}
</style>
