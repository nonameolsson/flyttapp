<script lang="ts">
	// Variant 3, "sheet": the tag names its status on a button that says it
	// opens; every status is a row in a sheet from the bottom of the screen.
	import { m } from '#lib/paraglide/messages.js';
	import { statusLabel } from '#lib/listings/labels.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';
	import StatusChoices from './StatusChoices.svelte';

	type Props = {
		id: string;
		name: string;
		status: ListingStatusName;
		viewingAt: string | null;
		timeZone: string;
	};

	let { id, name, status, viewingAt, timeZone }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let open = $state(false);
	let ended = $derived(status === 'rejected' || status === 'declined');

	function show() {
		open = true;
		// The dialog renders on the next tick.
		queueMicrotask(() => dialog?.showModal());
	}
</script>

<button
	type="button"
	class="status-button"
	class:ended
	aria-haspopup="dialog"
	aria-label={m.status_change_of({ name })}
	onclick={show}
>
	<span class="label">{m.status_button_label()}</span>
	<span class="value">{statusLabel[status]()}</span>
</button>

{#if open}
	<dialog
		bind:this={dialog}
		class="status-sheet"
		aria-labelledby="status-sheet-{id}"
		onclose={() => (open = false)}
		onclick={(event) => {
			// A tap on the backdrop puts the sheet away.
			if (event.target === dialog) dialog?.close();
		}}
	>
		<div class="sheet">
			<div class="sheet-head">
				<div>
					<h2 id="status-sheet-{id}">{m.status_current()}</h2>
					<p class="muted small">{name}</p>
				</div>
				<button type="button" class="link close" onclick={() => dialog?.close()}>
					{m.status_sheet_close()}
				</button>
			</div>
			<StatusChoices
				{id}
				{status}
				{viewingAt}
				{timeZone}
				layout="list"
				ondone={() => dialog?.close()}
			/>
		</div>
	</dialog>
{/if}

<style>
	.status-button {
		display: inline-grid;
		justify-items: start;
		align-content: center;
		gap: 0;
		min-height: 2.75rem;
		max-width: 11rem;
		padding: 0.2rem 1.9rem 0.2rem 0.6rem;
		background: var(--color-surface) var(--chevron) no-repeat right 0.6rem center / 0.7rem;
		color: var(--color-accent);
		border: 2px solid var(--color-accent);
		text-align: left;
	}

	.status-button.ended {
		color: var(--color-error);
		border-color: var(--color-error);
	}

	.label {
		font-size: 0.65rem;
		letter-spacing: 0.12em;
		color: var(--color-muted);
		line-height: 1.1;
	}

	.value {
		font-size: 0.9rem;
		letter-spacing: 0.08em;
		line-height: 1.15;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media (hover: hover) {
		.status-button:hover {
			background-color: color-mix(in srgb, var(--color-keyline) 8%, var(--color-surface));
		}
	}

	.status-sheet {
		margin: auto auto 0;
		width: 100%;
		max-width: 28rem;
		max-height: calc(100dvh - 3rem);
		padding: 0;
		border: 1px solid var(--color-keyline);
		border-bottom: none;
		border-radius: var(--radius) var(--radius) 0 0;
		background: var(--color-surface);
		color: var(--color-text);
	}

	.status-sheet[open] {
		animation: sheet-up 260ms cubic-bezier(0.16, 1, 0.3, 1);
	}

	.status-sheet::backdrop {
		background: color-mix(in srgb, var(--color-shell) 55%, transparent);
	}

	@media (min-width: 48rem) {
		.status-sheet {
			margin: auto;
			border-bottom: 1px solid var(--color-keyline);
			border-radius: var(--radius);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.status-sheet[open] {
			animation: none;
		}
	}

	@keyframes sheet-up {
		from {
			transform: translateY(100%);
		}
	}

	.sheet {
		padding: 0.5rem 1rem calc(1rem + env(safe-area-inset-bottom));
	}

	.sheet-head {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.5rem;
		padding-top: 0.5rem;
	}

	.sheet-head h2 {
		margin: 0;
		font-size: 1.2rem;
	}

	.sheet-head p {
		margin: 0.1rem 0 0;
	}

	.close {
		min-height: 2.75rem;
		font-weight: 700;
	}
</style>
