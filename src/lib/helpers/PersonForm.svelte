<script lang="ts">
	// Someone who helps with the move, written down by a member (spec 7.19).
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { focusStay } from '#lib/helpers/focus-stay.ts';
	import StayFields from '#lib/helpers/StayFields.svelte';
	import {
		byTime,
		INVITE_LIMITS,
		looksLikeCode,
		partName,
		partWhen,
		standing,
		stayProblem,
		wrongEnd,
		type InvitePerson
	} from '#lib/invite.ts';
	import { kept } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InviteForm } from '#lib/server/invite-actions.ts';
	import type { MovePartFields, MoveStay } from '#lib/supabase/database.types.ts';

	let {
		person,
		parts,
		today,
		form,
		dirty = $bindable(false),
		onsaved,
		oncancel
	}: {
		/** Someone to change; none for someone new. */
		person?: InvitePerson;
		parts: readonly (MovePartFields & { id: string })[];
		today: string;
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
	let answer = $state<'coming' | 'waiting' | 'declined'>(
		// Who said yes to another day is asked about it here, with what they said.
		!first ? 'waiting' : first.parts.length > 0 ? 'coming' : standing(first)
	);
	let ticked = $state<string[]>([...(first?.parts ?? [])]);
	let stays = $state<Record<string, MoveStay>>({ ...first?.stays });
	const typed = $derived(
		JSON.stringify([
			name,
			note,
			answer,
			[...ticked].sort().map((id) => [id, stays[id]?.from ?? null, stays[id]?.until ?? null])
		])
	);
	const before = untrack(() => typed);
	$effect(() => {
		dirty = typed !== before;
		return () => (dirty = false);
	});
	let sending = $state(false);
	const sorted = $derived([...parts].sort(byTime));
	/** Said once it is to be saved. What they said before the part was moved is left as it was. */
	let checked = $state(false);
	function wrongStay(part: (typeof parts)[number]) {
		const stay = stays[part.id];
		const was = first?.stays[part.id];
		if (!checked || !stay || !ticked.includes(part.id)) return null;
		if (was && was.from === stay.from && was.until === stay.until) return null;
		return stayProblem(part, stay);
	}
</script>

<form
	class="person-form"
	method="POST"
	action="?/person"
	novalidate
	aria-label={person?.name ?? m.invite_person_add()}
	use:enhance={(input) => {
		checked = true;
		const off = answer === 'coming' ? sorted.find(wrongStay) : undefined;
		if (off) {
			input.cancel();
			void tick().then(() => focusStay(off.id, wrongEnd(off, stays[off.id])));
			return;
		}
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
			<div class="choices parts">
				{#each sorted as part (part.id)}
					<div class="to">
						<label>
							<input type="checkbox" name="part" value={part.id} bind:group={ticked} />
							<span>
								{partName(part, getLocale())}
								<span class="muted small">{partWhen(part, today, getLocale())}</span>
							</span>
						</label>
						{#if ticked.includes(part.id)}
							<StayFields
								{part}
								name={partName(part, getLocale())}
								label={m.invite_stay_member()}
								bind:stay={stays[part.id]}
								wrong={wrongStay(part)}
								locale={getLocale()}
							/>
						{/if}
					</div>
				{/each}
			</div>
			{#if person && person.moved.length + person.unconfirmed.length > 0}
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

	.parts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}

	.parts label > span {
		display: grid;
		padding-block: 0.25rem;
	}

	.to :global(.stay) {
		margin: 0 0 0.5rem;
		padding-left: min(1.85rem, 8%);
	}

	.choices input {
		flex: none;
		width: 1.35rem;
		height: 1.35rem;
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
