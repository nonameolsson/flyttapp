<script lang="ts">
	// Someone who helps with the move, written down by a member (spec 7.19).
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import {
		byTime,
		INVITE_LIMITS,
		looksLikeCode,
		partName,
		standing,
		type InvitePerson
	} from '#lib/invite.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MovePartFields } from '#lib/supabase/database.types.ts';

	let {
		person,
		parts,
		form,
		dirty = $bindable(false),
		onsaved,
		oncancel
	}: {
		/** Someone to change; none for someone new. */
		person?: InvitePerson;
		parts: readonly (MovePartFields & { id: string })[];
		form: InviteForm | null;
		/** Something is typed that is not saved. */
		dirty?: boolean;
		onsaved: (name: string) => void;
		oncancel: () => void;
	} = $props();

	const key = $derived(person?.id ?? 'new');
	const mine = $derived(form?.about === (person?.id ?? 'new-person') ? form : null);
	const problem = $derived(mine?.personProblem ?? null);
	// Read once: what is typed stays while the page is read again.
	const first = untrack(() => person);
	let name = $state(first?.name ?? '');
	let note = $state(first?.note ?? '');
	let answer = $state<'coming' | 'waiting' | 'declined'>(first ? standing(first) : 'waiting');
	let ticked = $state<string[]>([...(first?.parts ?? [])]);
	const typed = $derived(JSON.stringify([name, note, answer, [...ticked].sort()]));
	const before = untrack(() => typed);
	$effect(() => {
		dirty = typed !== before;
		return () => (dirty = false);
	});
	let sending = $state(false);
	const sorted = $derived([...parts].sort(byTime));
</script>

<form
	class="person-form"
	method="POST"
	action="?/person"
	novalidate
	aria-label={person?.name ?? m.invite_person_add()}
	use:enhance={(input) => {
		sending = true;
		const saved = name.trim();
		return kept({
			reset: false,
			navigate: false,
			settled: () => (sending = false),
			after: (type) => {
				if (type === 'success') return onsaved(saved);
				void tick().then(() =>
					document
						.getElementById(
							`person-${key}-${problem === 'note' || problem === 'parts' ? problem : 'name'}`
						)
						?.focus()
				);
			}
		})(input);
	}}
>
	{#if person}<input type="hidden" name="id" value={person.id} />{/if}
	<div class="field">
		<label for="person-{key}-name">{m.invite_person_name()}</label>
		<input
			id="person-{key}-name"
			name="name"
			maxlength={INVITE_LIMITS.name}
			autocomplete="off"
			autocapitalize="words"
			bind:value={name}
			aria-invalid={problem === 'name' ? true : undefined}
			aria-describedby={problem === 'name' ? `person-${key}-error` : undefined}
		/>
		{#if problem === 'name'}
			<p class="field-error" id="person-{key}-error">{m.invite_person_error_name()}</p>
		{/if}
	</div>
	<fieldset>
		<legend>{m.invite_person_answer()}</legend>
		<div class="choices">
			{#if parts.length > 0}
				<label>
					<input type="radio" bind:group={answer} value="coming" />
					{m.invite_person_coming()}
				</label>
			{/if}
			<label>
				<input type="radio" bind:group={answer} value="waiting" />
				{m.invite_person_waiting()}
			</label>
			<label>
				<input type="radio" bind:group={answer} value="declined" />
				{m.invite_person_declined()}
			</label>
		</div>
		<input
			type="hidden"
			name="answer"
			value={{ coming: 'yes', waiting: 'unknown', declined: 'no' }[answer]}
		/>
	</fieldset>
	{#if answer === 'coming'}
		<fieldset id="person-{key}-parts" tabindex="-1">
			<legend>{m.invite_person_to()}</legend>
			{#if problem === 'parts'}
				<p class="field-error" id="person-{key}-parts-error" role="alert">
					{m.invite_person_error_parts()}
				</p>
			{/if}
			<div class="choices">
				{#each sorted as part (part.id)}
					<label>
						<input type="checkbox" name="part" value={part.id} bind:group={ticked} />
						{partName(part, getLocale())}
					</label>
				{/each}
			</div>
			{#if person && person.moved.length > 0}
				<p class="small">{m.invite_person_moved_hint()}</p>
			{/if}
		</fieldset>
	{/if}
	{#if person?.message}
		<p>{m.invite_person_wrote({ name: person.name, message: person.message })}</p>
	{/if}
	<div class="field">
		<label for="person-{key}-note">{m.invite_person_note()}</label>
		<input
			id="person-{key}-note"
			name="note"
			maxlength={INVITE_LIMITS.note}
			autocomplete="off"
			bind:value={note}
			aria-invalid={problem === 'note' ? true : undefined}
			aria-describedby="person-{key}-note-hint{problem === 'note'
				? ` person-${key}-note-error`
				: ''}"
		/>
		<p class="muted small" id="person-{key}-note-hint">{m.invite_person_note_hint()}</p>
		{#if problem === 'note'}
			<p class="field-error" id="person-{key}-note-error">{m.invite_error_note()}</p>
		{/if}
		<p class="small" role="status">
			{#if looksLikeCode(note)}{m.invite_code_warning()}{/if}
		</p>
	</div>
	{#if problem === 'many' || mine?.inviteFailed}
		<p class="error" role="alert">
			{problem === 'many' ? m.invite_person_error_many() : m.error_generic()}
		</p>
	{/if}
	<div class="ways">
		<button type="submit" disabled={sending} aria-busy={sending}>{m.invite_part_save()}</button>
		<button type="button" class="secondary" onclick={oncancel}>{m.nav_cancel()}</button>
	</div>
</form>

<style>
	.person-form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	p {
		margin: 0;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	fieldset:focus {
		outline: none;
	}

	legend {
		padding: 0;
		font-weight: 700;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	.choices label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		font-weight: 400;
	}

	.choices input {
		margin: 0;
	}

	input:not([type='radio'], [type='checkbox']) {
		min-height: 2.75rem;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}
</style>
