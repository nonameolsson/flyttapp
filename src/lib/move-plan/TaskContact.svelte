<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { formText } from '#lib/form.ts';
	import { formatPhone } from '#lib/contact.ts';
	import {
		CALL_RESULTS,
		isFollowUpDay,
		isResting,
		MAX_CALL_NOTE,
		type CallResult,
		type Contact
	} from '#lib/move-calls.ts';
	import { addDays } from '#lib/move-plan.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { MoveTaskRow } from '#lib/supabase/database.types.ts';

	/**
	 * Who to call about a task of the moving plan, what came of the call and a
	 * note from it (spec 7.19). The contact itself is changed under the task's Edit.
	 */
	let {
		task,
		contact,
		title,
		today,
		called,
		followUp,
		typedNote = '',
		noteBack,
		onresult,
		saveNote
	}: {
		task: Pick<MoveTaskRow, 'id' | 'done_at' | 'call_result' | 'follow_up_on'>;
		contact: Contact;
		title: string;
		today: string;
		/** The latest call, in words. */
		called: string;
		/** The day to get in touch again that a wait starts with. */
		followUp: string;
		/** What was typed here before the row was made again. */
		typedNote?: string;
		/** What came back from the server about the note. */
		noteBack: { error: string; value: string } | null;
		/** `sameCall`: only another day to get in touch again. */
		onresult: (
			result: CallResult | null,
			followUpOn: string | null,
			sameCall?: boolean
		) => SubmitFunction;
		saveNote: SubmitFunction;
	} = $props();

	const label: Record<CallResult, () => string> = {
		done: () => m.move_call_done(),
		waiting: () => m.move_call_waiting(),
		no_answer: () => m.move_call_no_answer()
	};
	const resting = $derived(isResting(task, today));
	/** An e-mail has no "no answer" of its own: it is waited for. */
	const results = $derived(
		contact.phone ? CALL_RESULTS : CALL_RESULTS.filter((result) => result !== 'no_answer')
	);

	// A day is typed in parts, and each part can be a day of its own: it is saved
	// when the field is left, or has been still for a moment.
	const STILL_MS = 1000;
	let wrongDay = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(timer));
	function dayTyped(input: HTMLInputElement) {
		wrongDay = false;
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (isFollowUpDay(input.value, today)) saveDay(input);
		}, STILL_MS);
	}
	function saveDay(input: HTMLInputElement) {
		clearTimeout(timer);
		if (input.value === task.follow_up_on) return;
		if (isFollowUpDay(input.value, today)) return input.form?.requestSubmit();
		input.value = task.follow_up_on ?? '';
		wrongDay = true;
	}
</script>

<div class="contact">
	<p id="contact-{task.id}" class="who" tabindex="-1">
		<strong>{contact.name}</strong>
		{#if contact.role}<span class="muted">{contact.role}</span>{/if}
	</p>
	<p class="reach">
		{#if contact.phone}
			<a class="button secondary" href="tel:{contact.phone}" rel="external">
				{m.move_contact_call({ phone: formatPhone(contact.phone) })}
			</a>
		{/if}
		{#if contact.email}
			<a
				class="button secondary"
				href="mailto:{encodeURIComponent(contact.email).replace('%40', '@')}"
				rel="external"
				aria-label={m.move_contact_write_label({ name: contact.name })}
			>
				{m.move_contact_write()}
			</a>
		{/if}
	</p>
	{#if called}<p class="called">{called}</p>{/if}
	{#if !task.done_at}
		<form
			method="POST"
			action="?/call"
			use:enhance={(input) => {
				const given = formText(input.formData, 'result');
				const result = CALL_RESULTS.find((name) => name === given) ?? null;
				return onresult(result, result === 'waiting' ? followUp : null)(input);
			}}
		>
			<input type="hidden" name="id" value={task.id} />
			<input type="hidden" name="follow_up_on" value={followUp} />
			<p id="call-{task.id}">
				{contact.phone ? m.move_call_before() : m.move_call_before_written()}
			</p>
			<div class="chips" role="group" aria-labelledby="call-{task.id}">
				{#each results as result (result)}
					<!-- Each tap is a new call; only the wait that goes on is ended by a tap. -->
					{@const ends = result === 'waiting' && resting}
					<button
						type="submit"
						name="result"
						value={ends ? '' : result}
						id="call-{result}-{task.id}"
						class="chip"
						aria-pressed={result === 'waiting' ? ends : undefined}
						aria-label={result === 'done' ? m.move_call_done_label({ task: title }) : undefined}
					>
						{label[result]()}
					</button>
				{/each}
			</div>
		</form>
		{#if resting}
			<form
				method="POST"
				action="?/call"
				novalidate
				use:enhance={(input) => {
					const day = formText(input.formData, 'follow_up_on');
					if (day === task.follow_up_on || !isFollowUpDay(day, today)) return input.cancel();
					return onresult('waiting', day, true)(input);
				}}
			>
				<input type="hidden" name="id" value={task.id} />
				<input type="hidden" name="result" value="waiting" />
				<input type="hidden" name="same" value="yes" />
				<label class="again">
					{m.move_call_again()}
					<input
						type="date"
						name="follow_up_on"
						value={task.follow_up_on}
						min={addDays(today, 1)}
						oninput={(event) => dayTyped(event.currentTarget)}
						onblur={(event) => saveDay(event.currentTarget)}
						aria-describedby={wrongDay ? `again-error-${task.id}` : undefined}
					/>
				</label>
				{#if wrongDay}
					<p class="error" role="alert" id="again-error-{task.id}">{m.move_call_day_wrong()}</p>
				{/if}
			</form>
		{/if}
	{/if}
	<details open={noteBack !== null || typedNote !== ''}>
		<summary id="call-note-{task.id}">{m.move_call_note()}</summary>
		<form
			method="POST"
			action="?/callNote"
			use:enhance={saveNote}
			class="note-form"
			data-keep="note-{task.id}"
		>
			<input type="hidden" name="id" value={task.id} />
			<label>
				{m.move_call_note_field()}
				<textarea
					name="call_note"
					rows="2"
					maxlength={MAX_CALL_NOTE}
					required
					defaultValue={noteBack?.value ?? typedNote}
					aria-invalid={noteBack ? true : undefined}
					aria-describedby="call-note-hint-{task.id}"></textarea>
			</label>
			{#if noteBack}
				<p class="error" role="alert" id="call-note-hint-{task.id}">
					{noteBack.error === 'personnummer'
						? m.move_error_personnummer()
						: noteBack.error === 'too_long'
							? m.move_call_note_long()
							: m.error_generic()}
				</p>
			{:else}
				<p class="hint" id="call-note-hint-{task.id}">{m.move_call_note_hint()}</p>
			{/if}
			<button type="submit" class="secondary">{m.move_save()}</button>
		</form>
	</details>
</div>

<style>
	.contact {
		margin: 0.5rem 0 0;
		padding-block: 0.5rem 0;
		border-top: 1px dashed var(--color-keyline);
	}

	p {
		margin: 0 0 0.35rem;
	}

	.who:focus {
		outline: none;
	}

	form {
		margin: 0;
	}

	.reach {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	.reach .button {
		min-width: 2.75rem;
		/* Large text needs the room: a word should not break inside its button. */
		padding-inline: min(1.1rem, 4vw);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.again,
	.note-form label {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.2rem;
	}

	.again {
		max-width: 14rem;
		margin-bottom: 0.5rem;
	}

	.note-form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		max-width: 24rem;
		margin: 0 0 0.75rem;
	}

	.note-form p {
		margin: -0.25rem 0 0;
	}

	.note-form > button {
		justify-self: start;
	}

	.hint {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}
</style>
