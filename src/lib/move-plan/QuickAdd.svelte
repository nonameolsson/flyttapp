<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { dateInWords } from '#lib/date-words.ts';
	import { MAX_MOVE_TITLE, nearDate, type TaskErrors } from '#lib/move-plan.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	/**
	 * One field and Enter adds a task to the moving plan (spec 7.19). A day
	 * written in it is offered as the task's date; who does it, a note and
	 * everything else comes after, on the task.
	 */
	let {
		text = $bindable(''),
		dropped = $bindable(''),
		listingId,
		today,
		errors = null,
		added = null,
		onedit
	}: {
		text?: string;
		/** The words the member does not want read as a day. */
		dropped?: string;
		listingId: string;
		today: string;
		/** The task came back: what was wrong, or nothing when it could not be saved. */
		errors?: TaskErrors | null;
		/** The task that was just added. */
		added?: { id: string; title: string | null; due_on: string | null } | null;
		onedit: (id: string) => void;
	} = $props();

	const found = $derived(dateInWords(text, today));
	const refused = $derived(found !== null && found.words.toLowerCase() === dropped);
	const near = (day: string) => nearDate(day, today, getLocale());

	let field: HTMLInputElement | undefined;
	/** How many tasks are on their way. */
	let sending = $state(0);
	/** The member went on to something else while a task was on its way. */
	let left = false;
	/** What came back is no longer what stands in the field. */
	let changed = $state(false);
	const problem = $derived(
		!errors || changed || sending > 0
			? ''
			: errors.title === 'personnummer'
				? m.move_error_personnummer()
				: errors.title === 'too_long'
					? m.move_error_title_long()
					: errors.title === 'required'
						? m.move_error_title()
						: m.error_generic()
	);
	const addedText = $derived(
		!added
			? ''
			: added.due_on
				? m.move_added_date({ task: added.title ?? '', date: near(added.due_on) })
				: m.move_added({ task: added.title ?? '' })
	);

	/** Read out: what was added at once, and a day once the typing has paused. */
	let spoken = $derived(addedText);
	const dateText = $derived(found && !refused ? m.move_quick_date({ date: near(found.day) }) : '');
	$effect(() => {
		if (!dateText) return;
		const said = dateText;
		const timer = setTimeout(() => (spoken = said), 700);
		return () => clearTimeout(timer);
	});

	function typed() {
		changed = true;
		// Other words, or the same ones in the next task, are read anew.
		if (dropped && !text.toLowerCase().includes(dropped)) dropped = '';
	}

	const submit: SubmitFunction = (input) => {
		// A second Enter, when the field is empty already.
		if (!text.trim()) return input.cancel();
		const sent = { text, dropped };
		input.formData.set('title', found && !refused ? found.rest : text);
		input.formData.set('due_on', found && !refused ? found.day : '');
		// Ready for the next one at once.
		text = dropped = '';
		sending += 1;
		left = false;
		field?.focus({ preventScroll: true });
		let saved = false;
		return kept({
			reset: false,
			after: (type) => (saved = type === 'success'),
			// Also without an answer. What came back is known a moment later.
			settled: () =>
				queueMicrotask(() => {
					sending -= 1;
					// The answer takes the focus from the field, but not from where the member went.
					if (!left) field?.focus({ preventScroll: true });
					if (saved) return;
					// Nothing that was typed is lost, also when the next one is begun.
					text = [sent.text, text].filter(Boolean).join(' ');
					dropped ||= sent.dropped;
					changed = false;
				})
		})(input);
	};
</script>

<p class="visually-hidden" role="status">{spoken}</p>
<form method="POST" action="?/add" use:enhance={submit} class="quick">
	<input type="hidden" name="listing" value={listingId} />
	<label for="title-new">{m.move_add_title()}</label>
	<div class="row">
		<input
			bind:this={field}
			bind:value={text}
			oninput={typed}
			onblur={({ relatedTarget }) => (left = relatedTarget !== document.body)}
			onfocus={() => (left = false)}
			id="title-new"
			name="title"
			type="text"
			maxlength={MAX_MOVE_TITLE}
			required={sending === 0}
			autocomplete="off"
			enterkeyhint="done"
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby={problem ? 'title-error-new' : 'hint-new'}
		/>
		<button type="submit" class="secondary">{m.move_add()}</button>
	</div>
	<!-- One line for all it says, so that the list under it stays where it is. -->
	<div class="says">
		{#if problem}
			<p class="field-error" role="alert" id="title-error-new">{problem}</p>
		{:else if found}
			<p>{refused ? m.move_quick_dropped() : dateText}</p>
			<button
				type="button"
				class="link"
				onclick={() => {
					dropped = refused ? '' : found.words.toLowerCase();
					spoken = refused ? dateText : m.move_quick_dropped();
					field?.focus();
				}}
			>
				{refused ? m.move_quick_take_date({ date: near(found.day) }) : m.move_quick_no_date()}
			</button>
		{:else if addedText && !text}
			<p>{addedText}</p>
			<button
				type="button"
				class="link"
				aria-label={m.move_edit_label({ task: added?.title ?? '' })}
				onclick={() => added && onedit(added.id)}
			>
				{m.move_edit()}
			</button>
		{:else}
			<p class="hint" id="hint-new">{m.move_quick_hint()}</p>
		{/if}
	</div>
</form>

<style>
	.quick {
		max-width: 36rem;
		margin: 0.35rem 0 0;
	}

	label {
		display: block;
		margin-bottom: 0.25rem;
		font-weight: 600;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.row input {
		flex: 1 1 12rem;
		min-width: 0;
	}

	.says {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
		min-height: 2.75rem;
		overflow-wrap: anywhere;
	}

	.says button {
		min-width: 2.75rem;
		min-height: 2.75rem;
	}

	p {
		margin: 0;
	}

	.hint {
		font-size: 0.875rem;
		color: var(--color-muted);
	}
</style>
