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
	 * In the feed (`brief`) a plan under way is one line that opens it: it lasts
	 * for weeks, and a card would hold the listings down all that time. The offer
	 * and the question whether the search is over stay a card, as they ask.
	 */
	let {
		slip,
		here = false,
		brief = false,
		quiet = false
	}: {
		slip: MoveSlipData;
		here?: boolean;
		brief?: boolean;
		/** Something more pressing stands above it, with the filled button. */
		quiet?: boolean;
	} = $props();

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

{#if brief && slip.kind === 'plan' && !slip.askSearch}
	<a class="move-line" {href}>
		<span class="line-title">{m.move_slip_title({ name: listingName(slip.listing) })}</span>
		<span class="progress">
			{m.move_progress({ done: slip.done, total: slip.total })}
			{#if slip.late > 0}
				<span class="late">{m.move_slip_late({ count: slip.late })}</span>
			{/if}
		</span>
		{#if slip.total > 0 && slip.done === slip.total}
			<span class="next">{m.move_all_done()}</span>
		{:else if slip.next}
			<span class="next">{nextText(slip.next)}</span>
		{/if}
	</a>
{:else}
	<section class="move-slip" aria-labelledby="move-slip-title">
		{#if slip.kind === 'offer'}
			<h2 id="move-slip-title">{m.move_offer_title()}</h2>
			{#if !here}<p class="name">{listingName(slip.listing)}</p>{/if}
			<p>{m.move_offer_body()}</p>
			<a class="button" class:secondary={quiet} {href}>{m.move_create()}</a>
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
{/if}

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

	/* The brief line: the whole of it opens the plan. */
	.move-line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.15rem 0.75rem;
		margin-bottom: 0.75rem;
		padding: 0.5rem 2rem 0.5rem 0.75rem;
		min-height: 2.75rem;
		position: relative;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		color: var(--color-text);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	/* The scheme's chevron, turned to point on to the plan. */
	.move-line::after {
		content: '';
		position: absolute;
		right: 0.75rem;
		top: 50%;
		width: 0.6rem;
		height: 0.6rem;
		background: var(--chevron) no-repeat center / contain;
		transform: translateY(-50%) rotate(-90deg);
	}

	.line-title {
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.move-line .next {
		flex-basis: 100%;
		font-size: 0.9rem;
		color: var(--color-muted);
	}
</style>
