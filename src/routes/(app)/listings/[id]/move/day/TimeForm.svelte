<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { DayTask } from '#lib/day-screen.ts';
	import { MAX_MOVE_NOTE, MAX_MOVE_TITLE, type TaskErrors } from '#lib/move-plan.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Adds a time to moving day (spec 7.19): when they get the keys, or something of their own. */
	let {
		handover = null,
		kind,
		day,
		form,
		onsaved,
		oncancel
	}: {
		/** The task for the keys, when the plan has it without a time. */
		handover?: DayTask | null;
		kind: 'handover' | 'custom';
		/** Suggested. */
		day: string;
		form: { about?: string; timeErrors?: TaskErrors; timeFailed?: boolean } | null;
		onsaved: () => void;
		oncancel: () => void;
	} = $props();

	const about = $derived(kind === 'handover' ? 'handover' : 'new-time');
	const mine = $derived(form?.about === about ? form : null);
	const errors = $derived<TaskErrors>(mine?.timeErrors ?? {});
	// Read once: what is typed stays while the page is read again.
	const start = untrack(() => ({ day: handover?.due_on ?? day, note: handover?.note ?? '' }));
	let sending = $state(false);
</script>

<form
	class="time-form"
	method="POST"
	action="?/time"
	novalidate
	use:enhance={(input) => {
		sending = true;
		return kept({
			reset: false,
			navigate: false,
			settled: () => (sending = false),
			after: (type) => {
				if (type === 'success') return onsaved();
				void tick().then(() =>
					document.querySelector<HTMLElement>('.time-form [aria-invalid="true"]')?.focus()
				);
			}
		})(input);
	}}
>
	<input type="hidden" name="kind" value={kind} />
	{#if kind === 'custom'}
		<label>
			{m.day_time_what()}
			<input
				id="{about}-title"
				name="title"
				maxlength={MAX_MOVE_TITLE}
				autocomplete="off"
				placeholder={m.day_time_example()}
				aria-invalid={errors.title ? true : undefined}
				aria-describedby={errors.title ? `${about}-title-error` : undefined}
			/>
		</label>
		{#if errors.title}
			<p class="error" id="{about}-title-error">
				{errors.title === 'required'
					? m.move_error_title()
					: errors.title === 'too_long'
						? m.move_error_title_long()
						: m.move_error_personnummer()}
			</p>
		{/if}
	{/if}
	<div class="pair">
		<label>
			{m.move_field_due()}
			<input
				type="date"
				name="due_on"
				defaultValue={start.day}
				aria-invalid={errors.due_on ? true : undefined}
				aria-describedby={errors.due_on ? `${about}-day-error` : undefined}
			/>
		</label>
		<label>
			{m.move_field_time()}
			<input
				id="{about}-time"
				type="time"
				name="at_time"
				aria-invalid={errors.at_time ? true : undefined}
				aria-describedby={errors.at_time ? `${about}-time-error` : undefined}
			/>
		</label>
	</div>
	{#if errors.due_on}<p class="error" id="{about}-day-error">{m.move_error_day()}</p>{/if}
	{#if errors.at_time}<p class="error" id="{about}-time-error">{m.day_time_error()}</p>{/if}
	<label>
		{kind === 'handover' ? m.day_handover_where() : m.move_field_note()}
		<textarea
			name="note"
			rows="2"
			maxlength={MAX_MOVE_NOTE}
			defaultValue={start.note}
			aria-invalid={errors.note ? true : undefined}
			aria-describedby="{about}-note-hint"></textarea>
	</label>
	{#if errors.note}
		<p class="error" id="{about}-note-hint">
			{errors.note === 'personnummer' ? m.move_error_personnummer() : m.move_error_note()}
		</p>
	{:else}
		<p class="hint" id="{about}-note-hint">{m.day_note_hint()}</p>
	{/if}
	{#if mine?.timeFailed}<p class="error" role="alert">{m.error_generic()}</p>{/if}
	<div class="ways">
		<button type="submit" disabled={sending} aria-busy={sending}>{m.move_save()}</button>
		<button type="button" class="secondary" onclick={oncancel}>{m.nav_cancel()}</button>
	</div>
</form>

<style>
	.time-form {
		display: grid;
		gap: 0.6rem;
		max-width: 32rem;
		margin: 0.5rem 0 0;
	}

	.time-form p {
		margin: 0;
	}

	.hint {
		font-size: 0.9rem;
		color: var(--color-muted);
	}

	.pair,
	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}

	.pair label {
		flex: 1 1 8rem;
	}
</style>
