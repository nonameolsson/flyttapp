<script lang="ts">
	// Every status a listing can be given from its key tag, as one form: a pick
	// saves at once, except a viewing, which asks for its time first (spec 7.3).
	// Shared by the three status flows on the tag (chips, sheet list, endings).
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { statusLabel } from '#lib/listings/labels.ts';
	import { instantToLocal, STATUS_ENDINGS, STATUS_STEPS, stepIndex } from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		id: string;
		status: ListingStatusName;
		viewingAt: string | null;
		timeZone: string;
		/** chips: a wrapped row of stamps; list: one row per status, for the sheet. */
		layout: 'chips' | 'list';
		/** Only the endings and "remove", for a flow that shows the steps itself. */
		endingsOnly?: boolean;
		/** Open with a viewing picked, waiting for its time. */
		pick?: ListingStatusName | null;
		ondone?: () => void;
	};

	let {
		id,
		status,
		viewingAt,
		timeZone,
		layout,
		endingsOnly = false,
		pick = null,
		ondone
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let picked = $state<ListingStatusName>(pick ?? status);
	let viewing = $derived(viewingAt ? instantToLocal(viewingAt, timeZone) : '');
	let saving = $state(false);

	function choose(event: Event & { currentTarget: HTMLInputElement }) {
		if (event.currentTarget.value !== 'viewing_booked') event.currentTarget.form?.requestSubmit();
	}
</script>

<form
	method="POST"
	action="?/status"
	class="status-choices {layout}"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			saving = false;
			if (result.type === 'success') ondone?.();
		};
	}}
>
	<input type="hidden" name="id" value={id} />
	<fieldset disabled={saving}>
		<legend class="visually-hidden">{m.status_current()}</legend>
		{#if !endingsOnly}
			<div class="group">
				{#each STATUS_STEPS as step, i (step)}
					<label class="choice" class:done={i < stepIndex(status)}>
						<input type="radio" name="status" value={step} bind:group={picked} onchange={choose} />
						<span class="mark" aria-hidden="true"></span>
						<span class="text">{statusLabel[step]()}</span>
					</label>
				{/each}
			</div>
		{/if}
		{#if picked === 'viewing_booked' && !endingsOnly}
			<div class="viewing">
				<label>
					{m.status_viewing_at()}
					<input type="datetime-local" name="viewing_at" value={viewing} />
				</label>
				<button type="submit">{m.status_viewing_save()}</button>
			</div>
		{/if}
		<div class="group endings-group">
			<span class="group-label">{m.status_group_endings()}</span>
			{#each STATUS_ENDINGS as ending (ending)}
				<label class="choice ending">
					<input type="radio" name="status" value={ending} bind:group={picked} onchange={choose} />
					<span class="mark" aria-hidden="true"></span>
					<span class="text">{statusLabel[ending]()}</span>
				</label>
			{/each}
		</div>
		<label class="choice remove">
			<input type="radio" name="status" value="new" bind:group={picked} onchange={choose} />
			<span class="text">
				<svg viewBox="0 0 12 16" aria-hidden="true">
					<path d="M1 1h10v14l-5-4-5 4z M1 1l10 14" />
				</svg>
				{m.status_remove()}
			</span>
		</label>
	</fieldset>
</form>

<style>
	.status-choices {
		margin: 0;
	}

	fieldset {
		border: none;
		padding: 0;
		margin: 0;
		min-width: 0;
		display: grid;
		gap: 0.6rem;
	}

	fieldset:disabled {
		opacity: 0.6;
	}

	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.group-label {
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.choice {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.75rem;
		margin: 0;
		cursor: pointer;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.85rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.choice input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	/* Chips: small stamps on the tag; the picked one is stamped, rotated. */
	.chips .choice .mark {
		display: none;
	}

	.chips .choice .text {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.chips .choice.done .text {
		color: var(--color-accent);
		border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
	}

	.chips .choice input:checked ~ .text {
		color: var(--color-accent);
		border: 2px solid currentColor;
		transform: rotate(-3deg);
	}

	.chips .choice.ending input:checked ~ .text {
		color: var(--color-error);
	}

	.chips .remove {
		justify-self: start;
	}

	/* List: one row per status in the sheet, a ring that fills as the search moves. */
	.list fieldset {
		gap: 0.25rem;
	}

	.list .group {
		display: grid;
		gap: 0;
	}

	.list .choice {
		display: flex;
		gap: 0.75rem;
		min-height: 3rem;
		padding: 0 0.25rem;
		font-size: 1rem;
		color: var(--color-text);
		border-bottom: 1px solid var(--color-border);
	}

	.list .group .choice:last-child {
		border-bottom: none;
	}

	.list .mark {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
		border: 2px solid var(--color-keyline);
		border-radius: 50%;
		background: var(--color-surface);
	}

	.list .choice.done .mark {
		background: var(--color-accent)
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 6.2l2.4 2.4 4.6-5' fill='none' stroke='white' stroke-width='2'/%3E%3C/svg%3E")
			no-repeat center / 0.75rem;
		border-color: var(--color-accent);
	}

	.list .choice input:checked ~ .mark {
		background: var(--color-accent);
		border-color: var(--color-accent);
		box-shadow: inset 0 0 0 3px var(--color-surface);
	}

	.list .choice input:checked ~ .text {
		color: var(--color-accent);
	}

	.list .choice.ending input:checked ~ .mark {
		background: var(--color-error);
		border-color: var(--color-error);
	}

	.list .choice.ending input:checked ~ .text {
		color: var(--color-error);
	}

	.list .endings-group {
		margin-top: 0.75rem;
		padding-top: 0.5rem;
		border-top: 2px dashed var(--color-border);
	}

	.list .endings-group .group-label {
		padding: 0 0.25rem;
	}

	.choice.remove {
		color: var(--color-muted);
		font-size: 0.85rem;
		border: none;
	}

	.remove .text {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}

	.chips .remove .text {
		border-style: dashed;
	}

	.remove svg {
		width: 0.6rem;
		height: 0.85rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linejoin: round;
	}

	.list .remove {
		margin-top: 0.5rem;
		padding: 0 0.25rem;
	}

	.choice:has(input:focus-visible) .text {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.choice:hover .text {
			color: var(--color-text);
		}
	}

	.viewing {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem;
		padding: 0.6rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.viewing label {
		flex: 1 1 12rem;
		display: grid;
		gap: 0.25rem;
		font-size: 0.9rem;
	}

	.viewing button {
		min-height: 2.75rem;
	}
</style>
