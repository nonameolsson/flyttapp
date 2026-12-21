<script lang="ts">
	// The AI summary on a listing's key tag (issue #55): one plain line about
	// the home and what to ask the landlord before applying, each point with
	// the listing's own words it rests on.
	import { m } from '#lib/paraglide/messages.js';
	import type { ShownSummary } from '#lib/listings/summary.ts';

	import { textLanguage } from '#lib/listings/language.ts';

	let {
		summary,
		listingLang
	}: {
		summary: ShownSummary;
		/** The language the listing itself is written in, for its quotes. */
		listingLang: 'sv' | 'en';
	} = $props();
</script>

<div class="summary">
	<p class="summary-text">
		<span class="box-label">{m.summary_label()}</span>
		{summary.text}
	</p>
	{#if summary.flags.length > 0}
		<p class="box-label flags-title">{m.summary_flags_title()}</p>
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
	{/if}
</div>

<style>
	.summary {
		margin: 0.75rem 0 0;
		padding-top: 0.75rem;
		border-top: 2px dashed var(--color-keyline);
	}

	.summary-text {
		margin: 0;
	}

	.summary-text .box-label {
		display: block;
		margin-bottom: 0.2rem;
	}

	.flags-title {
		margin: 0.6rem 0 0.2rem;
	}

	.flags {
		margin: 0;
		padding-left: 1.2rem;
	}

	.flags li + li {
		margin-top: 0.2rem;
	}

	q {
		display: block;
		font-size: 0.875rem;
		font-style: italic;
	}
</style>
