<script lang="ts">
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '$app/forms';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_MOVE_NOTE, MAX_MOVE_TITLE, type TaskErrors } from '#lib/move-plan.ts';
	import type { MoveTaskRow } from '#lib/supabase/database.types.ts';

	/** Adds a task to the moving plan, or edits one (spec 7.19). */
	let {
		task = null,
		listingId = '',
		appTitle = '',
		members,
		values = null,
		errors = null,
		submit = kept(),
		warn
	}: {
		task?: Pick<MoveTaskRow, 'id' | 'title' | 'due_on' | 'assignee_id' | 'note'> | null;
		/** The home whose plan a new task is added to. */
		listingId?: string;
		/** The app's own title for this task, in the reader's language. */
		appTitle?: string;
		members: { id: string; label: string }[];
		/** What the member typed when the form came back. */
		values?: Record<string, string> | null;
		/** The form came back: what was wrong, or nothing when it could not be saved. */
		errors?: TaskErrors | null;
		submit?: SubmitFunction;
		/** What a chosen date leads to, said before it is saved. */
		warn?: (due: string) => string | null;
	} = $props();

	/** The date picked but not saved yet. */
	let picked = $state<string | null>(null);
	const warning = $derived(picked && picked !== task?.due_on ? warn?.(picked) : null);

	const key = $derived(task?.id ?? 'new');
	const start = $derived(
		values ?? {
			title: task ? task.title || appTitle : '',
			due_on: task?.due_on ?? '',
			assignee_id: task?.assignee_id ?? '',
			note: task?.note ?? ''
		}
	);
</script>

<form
	method="POST"
	action={task ? '?/save' : '?/add'}
	use:enhance={submit}
	class="task-form"
	data-keep={key}
>
	{#if task}
		<input type="hidden" name="id" value={task.id} />
		<input type="hidden" name="app_title" value={appTitle} />
	{/if}
	{#if !task}<input type="hidden" name="listing" value={listingId} />{/if}
	{#if errors && Object.keys(errors).length === 0}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}

	<label>
		{m.move_field_title()}
		<input
			id="title-{key}"
			name="title"
			defaultValue={start.title}
			maxlength={MAX_MOVE_TITLE}
			required
			autocomplete="off"
			aria-invalid={errors?.title ? true : undefined}
			aria-describedby={errors?.title ? `title-error-${key}` : undefined}
		/>
	</label>
	{#if errors?.title}
		<p class="error" role="alert" id="title-error-{key}">
			{errors.title === 'required'
				? m.move_error_title()
				: errors.title === 'too_long'
					? m.move_error_title_long()
					: m.move_error_personnummer()}
		</p>
	{/if}

	<div class="pair">
		<label>
			{m.move_field_due()}
			<input
				type="date"
				name="due_on"
				defaultValue={start.due_on}
				oninput={(event) => (picked = event.currentTarget.value)}
				aria-invalid={errors?.due_on ? true : undefined}
				aria-describedby={errors?.due_on ? `due-error-${key}` : undefined}
			/>
		</label>
		{#if members.length > 1}
			<label>
				{m.move_field_who()}
				<select name="assignee_id" aria-invalid={errors?.assignee ? true : undefined}>
					<option value="" selected={start.assignee_id === ''}>{m.move_who_both()}</option>
					{#each members as member (member.id)}
						<option value={member.id} selected={start.assignee_id === member.id}>
							{member.label}
						</option>
					{/each}
				</select>
			</label>
		{/if}
	</div>
	{#if warn}
		<div role="status">
			{#if warning}<p class="warning">{warning}</p>{/if}
		</div>
	{/if}
	{#if errors?.due_on}
		<p class="error" role="alert" id="due-error-{key}">{m.move_error_day()}</p>
	{/if}
	{#if errors?.assignee}<p class="error" role="alert">{m.move_error_who()}</p>{/if}

	<label>
		{m.move_field_note()}
		<textarea
			name="note"
			rows="2"
			maxlength={MAX_MOVE_NOTE}
			defaultValue={start.note}
			aria-invalid={errors?.note ? true : undefined}
			aria-describedby="note-hint-{key}"></textarea>
	</label>
	{#if errors?.note}
		<p class="error" role="alert" id="note-hint-{key}">
			{errors.note === 'personnummer' ? m.move_error_personnummer() : m.move_error_note()}
		</p>
	{:else}
		<p class="hint" id="note-hint-{key}">{m.move_field_note_hint()}</p>
	{/if}

	<button type="submit" class={task ? undefined : 'secondary'}>
		{task ? m.move_save() : m.move_add()}
	</button>
</form>

<style>
	.task-form {
		display: grid;
		/* May shrink below the fields' own width, for enlarged text. */
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		max-width: 36rem;
		margin: 0;
	}

	label {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.2rem;
	}

	.pair {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 0.75rem;
	}

	.pair label {
		flex: 1 1 11rem;
		min-width: 0;
	}

	.hint {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	.hint,
	.error {
		margin: -0.25rem 0 0;
	}

	.warning {
		margin: 0;
		font-size: 0.875rem;
	}

	button {
		justify-self: start;
	}
</style>
