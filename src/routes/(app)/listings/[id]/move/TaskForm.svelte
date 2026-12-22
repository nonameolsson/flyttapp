<script lang="ts">
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { MAX_MOVE_NOTE, MAX_MOVE_TITLE, taskTitle, type TaskErrors } from '#lib/move-plan.ts';
	import type { MoveTaskRow } from '#lib/supabase/database.types.ts';

	/** Adds a task to the moving plan, or edits one (spec 7.19). */
	let {
		task = null,
		members,
		values = null,
		errors = null,
		submit
	}: {
		task?: Pick<MoveTaskRow, 'id' | 'kind' | 'title' | 'due_on' | 'assignee_id' | 'note'> | null;
		members: { id: string; label: string }[];
		/** What the member typed when the form came back. */
		values?: Record<string, string> | null;
		/** The form came back: what was wrong, or nothing when it could not be saved. */
		errors?: TaskErrors | null;
		submit?: SubmitFunction;
	} = $props();

	const key = $derived(task?.id ?? 'new');
	const start = $derived(
		values ?? {
			title: task ? taskTitle(task, getLocale()) : '',
			due_on: task?.due_on ?? '',
			assignee_id: task?.assignee_id ?? '',
			note: task?.note ?? ''
		}
	);
</script>

<form
	method="POST"
	action={task ? '?/save' : '?/add'}
	use:enhance={(input) => submit?.(input)}
	class="task-form"
>
	{#if task}<input type="hidden" name="id" value={task.id} />{/if}
	{#if errors && Object.keys(errors).length === 0}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}

	<label>
		{m.move_field_title()}
		<input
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
	<p class={errors?.note ? 'error' : 'hint'} id="note-hint-{key}">
		{errors?.note === 'personnummer'
			? m.move_error_personnummer()
			: errors?.note
				? m.move_error_note()
				: m.move_field_note_hint()}
	</p>

	<button type="submit" class={task ? undefined : 'secondary'}>
		{task ? m.move_save() : m.move_add()}
	</button>
</form>

<style>
	.task-form {
		display: grid;
		gap: 0.6rem;
		max-width: 36rem;
		margin: 0;
	}

	label {
		display: grid;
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

	button {
		justify-self: start;
	}
</style>
