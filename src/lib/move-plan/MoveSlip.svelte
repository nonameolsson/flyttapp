<script lang="ts">
	import { resolve } from '$app/paths';
	import { listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import type { MoveSlipData } from '#lib/server/move-plan.ts';

	type Plan = Extract<MoveSlipData, { kind: 'plan' }>;

	/**
	 * The moving plan, or the offer to make one (spec 7.19): at the top of the
	 * feed, and on the home's own page (`here`), which need not name the home.
	 */
	let { slip, here = false }: { slip: MoveSlipData; here?: boolean } = $props();

	/** What is next, and whose it is when it is not for both. */
	function nextText({ title: task, due_on, asap, who }: NonNullable<Plan['next']>): string {
		const date = formatQueueDate(due_on, getLocale());
		if (!who) return asap ? m.move_slip_next_asap({ task }) : m.move_slip_next({ task, date });
		if (who.you)
			return asap ? m.move_slip_next_you_asap({ task }) : m.move_slip_next_you({ task, date });
		const { name } = who;
		return asap
			? m.move_slip_next_other_asap({ name, task })
			: m.move_slip_next_other({ name, task, date });
	}

	const href = $derived(resolve('/(app)/listings/[id]/move', { id: slip.listing.id }));
</script>

<section class="move-slip" aria-labelledby="move-slip-title">
	{#if slip.kind === 'offer'}
		<h2 id="move-slip-title">{m.move_offer_title()}</h2>
		{#if !here}<p class="name">{listingName(slip.listing)}</p>{/if}
		<p>{m.move_offer_body()}</p>
		<a class="button" {href}>{m.move_create()}</a>
	{:else}
		<h2 id="move-slip-title">
			{here ? m.move_title() : m.move_slip_title({ name: listingName(slip.listing) })}
		</h2>
		<p class="progress">
			{m.move_progress({ done: slip.done, total: slip.total })}
			{#if slip.late > 0}
				<span class="late">{m.move_slip_late({ count: slip.late })}</span>
			{/if}
		</p>
		{#if slip.total > 0 && slip.done === slip.total}
			<p>{m.move_all_done()}</p>
		{/if}
		{#if slip.askSearch}
			<p>{m.move_search_title()}</p>
		{:else if slip.next}
			<p>
				{nextText(slip.next)}
			</p>
		{/if}
		<a class="button secondary" {href}>
			{slip.askSearch ? m.move_answer() : m.move_open()}
		</a>
	{/if}
</section>

<style>
	.move-slip {
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
	}

	h2,
	p {
		margin: 0 0 0.35rem;
	}

	.name {
		font-weight: 700;
	}

	.progress {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1rem;
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.late {
		color: var(--color-error);
	}

	.button {
		margin-top: 0.35rem;
	}
</style>
