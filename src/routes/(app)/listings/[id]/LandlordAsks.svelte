<script lang="ts">
	// What the home's landlord asks for (spec 7.5), beside how the income
	// compares with the rent. Two facts and no verdict: nothing is worked out
	// from the landlord's words.
	import { resolve } from '$app/paths';
	import type { IncomeState } from '#lib/costs.ts';
	import type { LandlordNote, LandlordTopic } from '#lib/landlord-notes.ts';
	import { formatDateInWords } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	type Props = {
		note: LandlordNote | null;
		/** Null without an income or a rent. */
		incomeText: string | null;
		/** Whether every income is in it, and whose is to be filled in. */
		income: { state: IncomeState; fillIn: string };
		/** Puts the question about income in the message to the landlord. */
		onask: () => void;
	};

	let { note, incomeText, income, onask }: Props = $props();

	const topicLabel: Record<LandlordTopic, () => string> = {
		income: m.landlord_topic_income,
		debts: m.landlord_topic_debts,
		people: m.landlord_topic_people,
		queue: m.landlord_topic_queue,
		other: m.landlord_topic_other
	};
</script>

{#snippet fillIn()}
	<a class="tap" href="{resolve('/(app)/finances')}#f-monthly_income-{income.fillIn}">
		{m.income_ratio_fill_in()}
	</a>
{/snippet}

<div class="asks">
	{#if incomeText}
		<p><strong>{incomeText}.</strong></p>
		{#if income.state === 'partial'}
			<p>{m.income_ratio_partial()} {@render fillIn()}</p>
		{/if}
		{#if note?.basis}<p>{note.basis}</p>{/if}
	{:else if income.state === 'missing'}
		<p>{@render fillIn()}. {m.income_ratio_missing()}</p>
	{:else if income.state === 'failed'}
		<p>{m.income_ratio_failed()}</p>
	{/if}

	{#if note}
		<ul>
			{#each note.points as point (point.topic)}
				<li><strong>{topicLabel[point.topic]()}:</strong> {point.text}</li>
			{/each}
		</ul>
		<a class="policy small" href={note.url} target="_blank" rel="noopener noreferrer external">
			{note.source} ↗
		</a>
		<p class="muted small">{m.landlord_asks_read({ date: formatDateInWords(note.readAt) })}</p>
	{:else}
		<p>{m.landlord_asks_unknown()}</p>
		<p>{m.landlord_asks_question()}</p>
		<p>
			<button type="button" class="link tap" onclick={onask}>
				{m.landlord_asks_add()}
			</button>
		</p>
		<p class="muted small">{m.landlord_asks_differ()}</p>
	{/if}
</div>

<style>
	/* A line stays short enough to read on a wide screen. */
	.asks {
		max-width: 65ch;
	}

	p,
	li {
		text-wrap: pretty;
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
		padding-block: 0.75rem;
		overflow-wrap: anywhere;
	}

	p:last-child {
		margin-bottom: 0;
	}
</style>
