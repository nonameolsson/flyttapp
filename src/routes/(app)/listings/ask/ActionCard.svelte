<script lang="ts">
	// A change the chat suggests (issue #157, spec 7.17): what it is, on which
	// listing, and a tap to approve it or not. The listing's name and what it
	// changes from come from the database, not from the model's words.
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { formatWeekdayTime, listingName, statusLabel } from '#lib/listings/labels.ts';
	import type { ActionCard, ActionProgress, ActionUndo } from '#lib/listings/ask-actions.ts';

	type Props = {
		action: ActionCard;
		progress: ActionProgress;
		disabled: boolean;
		onapprove: () => void;
		ondecline: () => void;
		onundo: (undo: ActionUndo) => void;
	};

	let { action, progress, disabled, onapprove, ondecline, onundo }: Props = $props();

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

	// The change is not made (yet), so what it would remove still matters.
	let ahead = $derived(progress === 'waiting' || progress === 'saving' || progress === 'unsaved');

	function act(run: () => void) {
		// The buttons go away: keep the keyboard and screen reader on the card.
		card?.focus();
		run();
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
	{:else if change.name === 'set_status' && preview.viewing_at && ahead}
		<p class="warning">{m.ask_action_viewing_lost({ date: day(preview.viewing_at) })}</p>
	{/if}

	{#if progress === 'waiting'}
		<div class="buttons">
			<button
				type="button"
				aria-describedby="{uid}-listing {uid}-what"
				{disabled}
				onclick={() => act(onapprove)}
			>
				{approve[change.name]()}
			</button>
			<button
				type="button"
				class="secondary"
				aria-describedby="{uid}-listing {uid}-what"
				{disabled}
				onclick={() => act(ondecline)}
			>
				{m.ask_action_decline()}
			</button>
		</div>
	{:else if progress === 'saving' || progress === 'undoing'}
		<p class="muted">
			{progress === 'saving' ? m.ask_action_saving() : m.ask_action_undoing()}
		</p>
	{:else if progress === 'unsaved'}
		<p class="error">{m.ask_action_unsaved()}</p>
		<div class="buttons">
			<button
				type="button"
				aria-describedby="{uid}-listing {uid}-what"
				{disabled}
				onclick={() => act(onapprove)}
			>
				{m.ask_retry()}
			</button>
		</div>
	{:else if progress === 'declined' || progress === 'undone'}
		<p class="muted">
			{progress === 'undone' ? m.ask_action_undone() : m.ask_action_declined()}
		</p>
	{:else}
		<div class="saved">
			<span class="stamp good">{m.ask_action_done()}</span>
			{#if action.undo && progress !== 'changed_since'}
				<button
					type="button"
					class="link undo"
					aria-describedby="{uid}-listing {uid}-what"
					{disabled}
					onclick={() => act(() => action.undo && onundo(action.undo))}
				>
					{m.feed_undo()}
				</button>
			{/if}
		</div>
		{#if progress === 'not_undone'}
			<p class="error">{m.ask_action_not_undone()}</p>
		{:else if progress === 'changed_since'}
			<p class="error">{m.ask_action_changed_since()}</p>
		{/if}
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

	.saved {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem;
	}

	.undo {
		min-height: 2.75rem;
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}
</style>
