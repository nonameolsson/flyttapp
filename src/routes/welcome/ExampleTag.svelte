<script lang="ts">
	import { distanceText, formatNumber, typeLabel } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ScoredListing } from '#lib/scoring.ts';
	import type { ExampleHome } from '#lib/visitor.ts';
	import ScoreFigure from './ScoreFigure.svelte';
	import { land } from './transitions.ts';

	/** The score a new member is alerted from (spec 7.4), which the feed stamps. */
	const STRONG = 70;

	let { home, result }: { home: ExampleHome; result: ScoredListing } = $props();
</script>

<!-- A key tag as in the feed (ListingTag.svelte), with nothing to press. -->
<div class="coupon" class:dimmed={result.hidden !== null}>
	<div class="stub">
		<span class="stub-label">{m.listing_box_score()}</span>
		<!-- A home that is too expensive is not weighed against the others. -->
		<span class="stub-score">
			{#if result.hidden === null}<ScoreFigure score={result.score} />{:else}–{/if}
		</span>
	</div>
	<div class="coupon-body">
		<h3 class="coupon-heading"><span class="coupon-title">{home.address}</span></h3>
		<p class="coupon-meta">{typeLabel[home.type]()} · {distanceText(home.km)}</p>
		<div class="stamps">
			{#if result.hidden === 'over_budget'}
				<span class="stamp" in:land>{m.listing_hidden_over_budget()}</span>
			{:else}
				{#if result.overBudget}<span class="stamp" in:land>{m.listing_over_budget()}</span>{/if}
				<!-- One verdict: "good match" beside "over budget" would take it back. -->
				{#if result.score >= STRONG && !result.overBudget}
					<span class="stamp good" in:land>{m.listing_strong_match()}</span>
				{/if}
				{#if home.daysOld === 0}<span class="stamp new">{m.listing_new()}</span>{/if}
			{/if}
		</div>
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
