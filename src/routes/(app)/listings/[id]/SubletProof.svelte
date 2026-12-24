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

	const CHECKED = '2026-12-24';

	let {
		description,
		listingLang,
		onask
	}: {
		description: string | null;
		/** The language the listing itself is written in, for its quote. */
		listingLang: 'sv' | 'en';
		/** Puts the question in the letter; null when there is none to write. */
		onask: ((questions: Question[]) => void) | null;
	} = $props();

	let quote = $derived(statedConsent(description));
	const kept = keptOpen();

	const CASES = [
		{
			line: m.sublet_who_rented,
			link: { href: 'https://lagen.nu/1970:994#K12P39', label: m.sublet_link_rented }
		},
		{
			line: m.sublet_who_association,
			link: { href: 'https://lagen.nu/1991:614#K7P10', label: m.sublet_link_association }
		},
		{
			line: m.sublet_who_owned,
			link: { href: 'https://lagen.nu/2026:772', label: m.rent_rules_link_owner_law }
		},
		{
			line: m.sublet_who_tribunal_rented,
			link: { href: 'https://lagen.nu/1970:994#K12P40', label: m.sublet_link_tribunal_rented }
		},
		{
			line: m.sublet_who_tribunal_association,
			link: {
				href: 'https://lagen.nu/1991:614#K7P11',
				label: m.sublet_link_tribunal_association
			}
		}
	];

	function ask() {
		onask?.([
			{
				sv: m.sublet_question({}, { locale: 'sv' }),
				en: m.sublet_question({}, { locale: 'en' })
			}
		]);
	}
</script>

<!-- Folded, unless the ad says something worth reading at once. -->
<details class="proof" open={kept('proof', quote !== null)}>
	<summary>{m.sublet_who()}</summary>
	{#if quote}
		<p>{m.sublet_stated()}</p>
		<blockquote lang={textLanguage(quote, listingLang)}><q>{quote}</q></blockquote>
		<p>{m.sublet_stated_ask()}</p>
	{/if}

	<ul>
		{#each CASES as rule (rule.link.href)}
			<li>
				{rule.line()}
				<a class="small" href={rule.link.href} target="_blank" rel="noopener noreferrer external">
					{rule.link.label()} <span aria-hidden="true">↗</span>
				</a>
			</li>
		{/each}
	</ul>

	<p>{m.sublet_cover()}</p>
	{#if onask}
		<button type="button" class="secondary" onclick={ask}>{m.sublet_ask()}</button>
	{/if}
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
		margin-bottom: 0.75rem;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
