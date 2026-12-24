<script lang="ts">
	// Who has to agree to a second-hand letting, and a question that asks for
	// proof of it (spec 7.6). For homes that are or may be second-hand, never
	// first-hand ones. Says nothing about whether a consent is valid. Checked
	// against the laws on CHECKED; read them again before changing the text, and
	// move the date.
	import { keptOpen } from '#lib/kept-open.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { formatDateInWords } from '#lib/listings/labels.ts';
	import { statedConsent } from '#lib/listings/sublet-consent.ts';
	import type { Question } from '#lib/messages.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListingType } from '#lib/supabase/database.types.ts';

	const CHECKED = '2026-12-24';

	let {
		description,
		listingLang,
		type,
		onask,
		inLetter
	}: {
		description: string | null;
		/** The language the listing itself is written in, for its quote. */
		listingLang: 'sv' | 'en';
		type: ListingType;
		/** Puts the question in the letter; null when there is none to write. */
		onask: ((questions: Question[]) => void) | null;
		/** Whether the letter already holds a question. */
		inLetter: (question: Question) => boolean;
	} = $props();

	let quote = $derived(statedConsent(description));
	const kept = keptOpen();

	const RENTED = {
		line: m.sublet_who_rented,
		href: 'https://lagen.nu/1970:994#K12P39',
		label: m.sublet_link_rented
	};
	const ASSOCIATION = {
		line: m.sublet_who_association,
		href: 'https://lagen.nu/1991:614#K7P10',
		label: m.sublet_link_association
	};
	const OWNED = {
		line: m.sublet_who_owned,
		href: 'https://lagen.nu/2026:772',
		label: m.sublet_link_owner
	};
	// A house is most often its owner's own.
	let cases = $derived(
		type === 'house' ? [OWNED, RENTED, ASSOCIATION] : [RENTED, ASSOCIATION, OWNED]
	);

	const question: Question = {
		sv: m.sublet_question({}, { locale: 'sv' }),
		en: m.sublet_question({}, { locale: 'en' })
	};
	let asked = $derived(inLetter(question));
</script>

<!-- Folded, unless the ad says something worth reading at once. -->
<details class="proof" open={kept('proof', quote !== null)}>
	<summary>{m.sublet_who()}</summary>
	{#if quote}
		<p>{m.sublet_stated()}</p>
		<blockquote lang={textLanguage(quote, listingLang)}><q>{quote}</q></blockquote>
		<p>{m.sublet_stated_ask()}</p>
	{/if}

	{#if onask}
		<button type="button" class="secondary" onclick={() => onask([question])}>
			{m.sublet_ask()}
		</button>
		<!-- There before its words: a screen reader says what arrives in it. -->
		<p class="small asked" role="status">{asked ? m.sublet_asked() : ''}</p>
	{/if}

	<ul>
		{#each cases as rule (rule.href)}
			<li>{rule.line()}</li>
		{/each}
	</ul>

	<p>{m.sublet_cover()}</p>
	<p class="small label">{m.sublet_sources()}:</p>
	<p class="small sources">
		{#each cases as rule (rule.href)}
			<a href={rule.href} target="_blank" rel="noopener noreferrer external">
				{rule.label()} <span aria-hidden="true">↗</span>
			</a>
		{/each}
	</p>
	<p class="muted small">{m.rent_rules_checked({ date: formatDateInWords(CHECKED) })}</p>
</details>

<style>
	.proof {
		max-width: 65ch;
	}

	/* A line under the step, not a heading of its own. */
	summary {
		min-height: 2.75rem;
		font: inherit;
		text-transform: none;
		letter-spacing: normal;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}

	p {
		margin: 0 0 0.6rem;
		text-wrap: pretty;
	}

	blockquote {
		margin: 0 0 0.6rem;
		font-style: italic;
	}

	ul {
		margin: 0 0 0.75rem;
		padding-left: 1.1rem;
	}

	li {
		margin-bottom: 0.4rem;
		text-wrap: pretty;
	}

	a {
		display: block;
		padding-block: 0.75rem;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	button {
		min-height: 2.75rem;
		margin-bottom: 0.25rem;
	}

	.asked:empty {
		margin: 0;
	}

	.label {
		margin: 0;
	}

	/* One row where there is room. */
	.sources {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.25rem;
	}

	.sources a {
		min-width: 0;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
