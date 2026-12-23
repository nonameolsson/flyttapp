<script lang="ts">
	// What to ask the landlord before applying (spec 7.2): what the AI summary
	// found unclear, each point with the listing's own words it rests on, and
	// what they require when the app has not read it. One tap puts them in the
	// letter.
	import { m } from '#lib/paraglide/messages.js';
	import { textLanguage } from '#lib/listings/language.ts';
	import type { ShownSummary } from '#lib/listings/summary.ts';
	import type { Question } from '#lib/messages.ts';
	import Fold from './Fold.svelte';

	let {
		flags = [],
		income,
		listingLang,
		open = $bindable(false),
		onask
	}: {
		flags?: ShownSummary['flags'];
		/** The question about income, when what the landlord requires is not known. */
		income: { text: string; ask: Question } | null;
		/** The language the listing itself is written in, for its quotes. */
		listingLang: 'sv' | 'en';
		open?: boolean;
		/** Puts the questions in the letter; null when there is none left to write. */
		onask: ((questions: Question[]) => void) | null;
	} = $props();

	let questions = $derived([...flags, ...(income ? [{ ...income, quote: null }] : [])]);
</script>

{#if questions.length > 0}
	<Fold
		title={m.summary_flags_title()}
		count={questions.length}
		answer={questions.map((question) => question.text).join(' ')}
		bind:open
	>
		<ul>
			{#each questions as question, i (i)}
				<li>
					{question.text}
					{#if question.quote}
						<q class="muted" lang={textLanguage(question.quote, listingLang)}>{question.quote}</q>
					{/if}
				</li>
			{/each}
		</ul>
		{#if onask}
			<button
				type="button"
				class="secondary"
				onclick={() => onask(questions.map((question) => question.ask))}
			>
				{m.questions_add()}
			</button>
		{/if}
	</Fold>
{/if}

<style>
	ul {
		margin: 0;
		padding-left: 1.2rem;
	}

	li + li {
		margin-top: 0.4rem;
	}

	q {
		display: block;
		font-size: 0.875rem;
		font-style: italic;
	}

	button {
		min-height: 2.75rem;
		margin-top: 0.75rem;
	}
</style>
