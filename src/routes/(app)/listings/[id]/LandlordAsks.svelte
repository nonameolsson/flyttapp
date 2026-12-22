<script lang="ts">
	// What the home's landlord asks for (spec 7.5), beside how the income
	// compares with the rent. Two facts and no verdict: nothing is worked out
	// from the landlord's words.
	import { resolve } from '$app/paths';
	import type { LandlordNote } from '#lib/landlord-notes.ts';
	import { formatDateInWords } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	type Props = {
		note: LandlordNote | null;
		/** Null without an income or a rent. */
		incomeText: string | null;
		incomeMissing: boolean;
	};

	let { note, incomeText, incomeMissing }: Props = $props();
</script>

<div class="asks">
	{#if incomeText}
		<p><strong>{incomeText}.</strong></p>
	{:else if incomeMissing}
		<p class="muted">
			{m.income_ratio_missing()}
			<a class="tap" href={resolve('/(app)/finances')}>{m.income_ratio_missing_link()}</a>
		</p>
	{/if}

	{#if note}
		<ul>
			{#each note.points as point (point)}
				<li>{point}</li>
			{/each}
		</ul>
		<a class="policy small" href={note.url} target="_blank" rel="noopener noreferrer external">
			{note.source} ↗
		</a>
		<p class="muted small">{m.landlord_asks_read({ date: formatDateInWords(note.readAt) })}</p>
	{:else}
		<p>{m.landlord_asks_unknown()}</p>
		<p class="muted small">{m.landlord_asks_differ()}</p>
	{/if}
</div>

<style>
	/* A line stays short enough to read on a wide screen. */
	.asks {
		max-width: 65ch;
	}

	p {
		margin: 0 0 0.6rem;
	}

	ul {
		margin: 0;
		padding-left: 1.1rem;
		/* With large text a long word breaks at a syllable. */
		hyphens: auto;
	}

	li + li {
		margin-top: 0.4rem;
	}

	/* A row of its own, tall enough for a thumb. */
	.policy {
		display: block;
		padding-block: 0.6rem;
		overflow-wrap: anywhere;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
