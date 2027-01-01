<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import type { MoveSlipData } from '#lib/move-next.ts';

	type Plan = Extract<MoveSlipData, { kind: 'plan' }>;

	/**
	 * The move on the home's own page (spec 7.19): how far the plan has come and
	 * the way to it, or the offer to make one.
	 */
	let {
		slip,
		inTab = false,
		quiet = false
	}: {
		slip: MoveSlipData;
		/** Flytten is about this home, and holds the plan with the rest of the move. */
		inTab?: boolean;
		/** Something more pressing stands above it, with the filled button. */
		quiet?: boolean;
	} = $props();

	/** What is next, and whose it is when it is not for both. */
	function nextText({
		title: task,
		due_on,
		asap,
		follow_up,
		who
	}: NonNullable<Plan['next']>): string {
		if (follow_up) return m.move_slip_next_follow_up({ task });
		if (!due_on) {
			if (!who) return m.move_slip_next_undated({ task });
			if (who.you) return m.move_slip_next_you_undated({ task });
			return m.move_slip_next_other_undated({ name: who.name, task });
		}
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
	/** To the form itself, which stands on Flytten for the home it is about. */
	const newPlan = $derived(inTab ? `${resolve('/(app)/move')}?new` : href);
</script>

<section class="move-slip" aria-labelledby="move-slip-title">
	{#if slip.kind === 'offer'}
		<h2 id="move-slip-title">{m.move_offer_title()}</h2>
		<p>{m.move_offer_body()}</p>
		{#if inTab}
			<p>{m.move_tab_here()}</p>
		{/if}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
		<a class="button" class:secondary={quiet} href={newPlan}>{m.move_create()}</a>
	{:else}
		<h2 id="move-slip-title">{m.move_title()}</h2>
		<p class="progress">
			{m.move_progress({ done: slip.done, total: slip.total })}
			{#if slip.late > 0}
				<span class="late">{m.move_slip_late({ count: slip.late })}</span>
			{/if}
		</p>
		{#if slip.total > 0 && slip.done === slip.total}
			<p>{m.move_all_done()}</p>
		{:else if slip.next}
			<p>{nextText(slip.next)}</p>
		{:else if slip.restsUntil}
			<p>{m.move_slip_resting({ date: formatQueueDate(slip.restsUntil, getLocale()) })}</p>
		{/if}
		{#if inTab}
			<a class="button secondary" href={resolve('/(app)/move')}>{m.move_tab_open()}</a>
		{:else}
			<a class="button secondary" {href}>{m.move_open()}</a>
		{/if}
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
