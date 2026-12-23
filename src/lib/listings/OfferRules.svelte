<script lang="ts">
	// What the landlord's own rules say about saying no to an offer and about
	// signing (spec 7.3): information beside the offer, with where it was read.
	import type { OfferRules } from '#lib/landlord-notes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';

	let {
		rules,
		only,
		level = 4
	}: {
		rules: OfferRules;
		/** Just the one that goes with the step being taken. */
		only?: 'refusal' | 'signing';
		level?: 3 | 4;
	} = $props();

	let parts = $derived(
		[
			// Without a rule for saying no, the household is told to ask.
			{ kind: 'refusal', title: m.offer_rules_refusal_title(), rule: rules.refusal },
			{ kind: 'signing', title: m.offer_rules_signing_title(), rule: rules.signing }
		].filter(({ kind, rule }) => (only ? kind === only : kind === 'refusal' || rule))
	);
</script>

<div class="offer-rules small">
	{#each parts as { kind, title, rule } (kind)}
		<div class="rule">
			<svelte:element this={`h${level}`} class="rule-title">{title}</svelte:element>
			<p>{rule?.text ?? m.offer_ask_refusal()}</p>
			{#if rule}
				<p class="muted">
					<a class="tap" href={rule.url} target="_blank" rel="noopener noreferrer external">
						{rule.source} <span aria-hidden="true">↗</span>
					</a>
					{m.offer_rules_read({ date: formatQueueDate(rule.readAt, getLocale()) })}
				</p>
			{/if}
		</div>
	{/each}
</div>

<style>
	.offer-rules {
		display: grid;
		gap: 0.6rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.rule-title {
		margin: 0 0 0.15rem;
		font-size: 0.8rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	p {
		max-width: 65ch;
		margin: 0;
	}

	/* The link on a line of its own, tall enough for a thumb. */
	a {
		display: flex;
		width: fit-content;
		max-width: 100%;
	}
</style>
