<script lang="ts">
	// Proof that a second-hand letting is allowed (spec 7.3): what the ad itself says
	// about it, and a question that asks for it. For homes that are or may be
	// second-hand, never first-hand ones. Says nothing about whether a consent is
	// valid. Who has to agree is among the rules (RentRules.svelte).
	import { textLanguage } from '#lib/listings/language.ts';
	import { statedConsent } from '#lib/listings/sublet-consent.ts';
	import type { Question } from '#lib/messages.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		description,
		listingLang,
		onask,
		inLetter,
		onconsent
	}: {
		description: string | null;
		/** The language the listing itself is written in, for its quote. */
		listingLang: 'sv' | 'en';
		/** Puts the question in the letter; null when there is none to write. */
		onask: ((questions: Question[]) => void) | null;
		/** Whether the letter already holds a question. */
		inLetter: (question: Question) => boolean;
		/** Goes to who has to agree, among the rules. */
		onconsent?: (event: MouseEvent) => void;
	} = $props();

	let quote = $derived(statedConsent(description));

	const question: Question = {
		sv: m.sublet_question({}, { locale: 'sv' }),
		en: m.sublet_question({}, { locale: 'en' })
	};
	let asked = $derived(inLetter(question));
</script>

<div class="proof">
	{#if quote}
		<p>{m.sublet_stated()}</p>
		<blockquote lang={textLanguage(quote, listingLang)}><q>{quote}</q></blockquote>
		<p>{m.sublet_stated_ask()}</p>
	{/if}
	<p class="muted small">{m.sublet_cover()}</p>

	<div class="ways">
		{#if onask}
			<button type="button" class="secondary" onclick={() => onask([question])}>
				{m.sublet_ask()}
			</button>
		{/if}
		{#if onconsent}
			<button type="button" class="link" onclick={onconsent}>{m.sublet_who()}</button>
		{/if}
	</div>
	{#if onask}
		<!-- There before its words: a screen reader says what arrives in it. -->
		<p class="small asked" role="status">{asked ? m.sublet_asked() : ''}</p>
	{/if}
</div>

<style>
	.proof {
		max-width: 65ch;
	}

	p {
		margin: 0 0 0.6rem;
		text-wrap: pretty;
	}

	blockquote {
		margin: 0 0 0.6rem;
		font-style: italic;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.25rem;
		margin-bottom: 0.25rem;
	}

	button {
		min-height: 2.75rem;
	}

	.asked:empty {
		margin: 0;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
