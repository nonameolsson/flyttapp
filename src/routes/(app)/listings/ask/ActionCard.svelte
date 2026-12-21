<script lang="ts">
	// A change the chat suggests (issue #157, spec 7.17): what it is, on which
	// listing, and a tap to approve it or not. The listing's name and what it
	// changes from come from the database, not from the model's words.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { formatWeekdayTime, listingName, statusLabel } from '#lib/listings/labels.ts';
	import type { ActionCard, ActionState } from '#lib/listings/ask-actions.ts';

	type Props = {
		action: ActionCard;
		/** `answered`: waits for the other cards; `unsure`: the answer broke off while saving. */
		progress: ActionState | 'answered' | 'unsure';
		disabled: boolean;
		onanswer: (approved: boolean) => void;
	};

	let { action, progress, disabled, onanswer }: Props = $props();

	const uid = $props.id();
	let card: HTMLElement | undefined = $state();
	let { change, preview } = $derived(action);

	const day = (iso: string) => formatWeekdayTime(iso, preview.time_zone);

	let what = $derived.by(() => {
		const from = statusLabel[preview.status]();
		if (change.name === 'add_note') return m.ask_action_note();
		if (change.name === 'set_status')
			return m.ask_action_status({ from, to: statusLabel[change.status]() });
		const to = day(change.viewing_at);
		return preview.viewing_at
			? m.ask_action_viewing_moved({ from: day(preview.viewing_at), to })
			: m.ask_action_viewing({ from, to });
	});

	const approve = {
		set_status: () => m.ask_action_approve_status(),
		set_viewing: () => m.ask_action_approve_viewing(),
		add_note: () => m.ask_action_approve_note()
	};

	function answer(approved: boolean) {
		// The buttons go away: keep the keyboard and screen reader on the card.
		card?.focus();
		onanswer(approved);
	}
</script>

<div
	class="card action"
	role="group"
	aria-labelledby="{uid}-label {uid}-listing {uid}-what"
	tabindex="-1"
	bind:this={card}
>
	<span class="label" id="{uid}-label">{m.ask_action_label()}</span>
	<p class="listing" id="{uid}-listing">
		<a href={resolve('/(app)/listings/[id]', { id: action.listingId })}>{listingName(preview)}</a>
	</p>
	<p id="{uid}-what">{what}</p>
	{#if change.name === 'add_note'}
		<p class="note">{change.text}</p>
	{:else if change.name === 'set_status' && preview.viewing_at}
		<p class="muted">{m.ask_action_viewing_lost({ date: day(preview.viewing_at) })}</p>
	{/if}

	{#if progress === 'waiting'}
		<div class="buttons">
			<button
				type="button"
				aria-describedby="{uid}-listing {uid}-what"
				{disabled}
				onclick={() => answer(true)}
			>
				{approve[change.name]()}
			</button>
			<button
				type="button"
				class="secondary"
				aria-describedby="{uid}-listing {uid}-what"
				{disabled}
				onclick={() => answer(false)}
			>
				{m.ask_action_decline()}
			</button>
		</div>
	{:else if progress === 'done'}
		<p><span class="stamp good">{m.ask_action_done()}</span></p>
	{:else if progress === 'failed'}
		<p class="error">{m.ask_action_failed()}</p>
	{:else}
		<p class="muted">
			{#if progress === 'saving'}
				{m.ask_action_saving()}
			{:else if progress === 'answered'}
				{m.ask_action_answered()}
			{:else if progress === 'unsure'}
				{m.ask_action_unsure()}
			{:else}
				{m.ask_action_declined()}
			{/if}
		</p>
	{/if}
</div>

<style>
	.action {
		display: grid;
		gap: 0.5rem;
		max-width: 40rem;
		margin: 0;
	}

	.action p {
		margin: 0;
	}

	.label {
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.listing {
		font-weight: 700;
	}

	/* As tall as a button for a thumb, without pushing the card's lines apart. */
	.listing a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		margin-block: -0.6rem;
	}

	.note {
		padding: 0.55rem 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}
</style>
