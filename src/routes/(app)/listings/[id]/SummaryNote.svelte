<script lang="ts">
	// The AI summary (issue #55): one plain line about the home, which leads its
	// group, and what to ask the landlord before applying, each point with the
	// listing's own words it rests on.
	import { m } from '#lib/paraglide/messages.js';
	import type { ShownSummary } from '#lib/listings/summary.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import Fold from './Fold.svelte';

	let {
		summary,
		listingLang,
		open = $bindable(false)
	}: {
		summary: ShownSummary;
		/** The language the listing itself is written in, for its quotes. */
		listingLang: 'sv' | 'en';
		/** Whether the questions are unfolded. */
		open?: boolean;
	} = $props();
</script>

<div class="part">
	<p class="summary-text">
		<span class="box-label">{m.summary_label()}</span>
		{summary.text}
	</p>
</div>
{#if summary.flags.length > 0}
	<Fold
		title={m.summary_flags_title()}
		count={summary.flags.length}
		answer={summary.flags.map((flag) => flag.text).join(' ')}
		bind:open
	>
		<ul class="flags">
			{#each summary.flags as flag, i (i)}
				<li>
					{flag.text}
					{#if flag.quote}
						<q class="muted" lang={textLanguage(flag.quote, listingLang)}>{flag.quote}</q>
					{/if}
				</li>
			{/each}
		</ul>
	</Fold>
{/if}

<style>
	.summary-text {
		margin: 0;
		max-width: 65ch;
	}

	.summary-text .box-label {
		display: block;
		margin-bottom: 0.2rem;
	}

	.flags {
		margin: 0;
		padding-left: 1.2rem;
	}

	.flags li + li {
		margin-top: 0.4rem;
	}

	q {
		display: block;
		font-size: 0.875rem;
		font-style: italic;
	}
</style>
