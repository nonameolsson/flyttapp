<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { formatPhone } from '#lib/contact.ts';
	import {
		MAX_CONTACT_EMAIL,
		MAX_CONTACT_NAME,
		MAX_CONTACT_ROLE,
		type Contact,
		type ContactErrors
	} from '#lib/move-calls.ts';
	import { m } from '#lib/paraglide/messages.js';

	/** Adds who to call about a task of the moving plan, or changes them (spec 7.19). */
	let {
		id,
		contact,
		contacts,
		usedFor = [],
		typed = null,
		errors = null,
		save,
		oncancel
	}: {
		/** The task's. */
		id: string;
		contact: Contact | null;
		/** The plan's other contacts, to pick from. */
		contacts: Contact[];
		/** The other tasks this contact is on, which a change reaches too. */
		usedFor?: string[];
		/** What was typed before the form came back, or before the plan folded. */
		typed?: Record<string, string> | null;
		errors?: ContactErrors | null;
		save: SubmitFunction;
		/** Closes the form without saving, where no fold does. */
		oncancel?: () => void;
	} = $props();

	/** Someone else in place of the contact, who stays on the other tasks. */
	let fresh = $state(untrack(() => typed?.contact_id === ''));
	const values = $derived<Record<string, string | null>>(typed ?? (fresh ? {} : { ...contact }));

	function startOver() {
		fresh = true;
		const name = document.getElementById(`contact-name-${id}`);
		for (const field of (name as HTMLInputElement | null)?.form?.elements ?? [])
			if (field instanceof HTMLInputElement && field.type !== 'hidden') field.value = '';
		name?.focus();
	}

	/** The last task about someone takes the number with it, for good: also when it gets another. */
	const send: SubmitFunction = (input) => {
		if (
			contact &&
			(input.formData.has('pick') || fresh) &&
			usedFor.length === 0 &&
			!confirm(m.move_contact_remove_confirm({ name: contact.name }))
		)
			return input.cancel();
		return save(input);
	};

	const phoneError = {
		missing: () => m.move_contact_error_missing(),
		invalid: () => m.move_contact_error_phone(),
		personnummer: () => m.move_error_personnummer()
	};
	const textError = {
		required: () => m.move_contact_error_name(),
		too_long: () => m.move_contact_error_long(),
		personnummer: () => m.move_error_personnummer()
	};
</script>

{#if contact && !fresh && usedFor.length > 0}
	<p class="hint">{m.move_contact_used_for({ tasks: usedFor.join(', ') })}</p>
{/if}
{#if contacts.length > 0}
	<form method="POST" action="?/contact" use:enhance={send} class="known">
		<input type="hidden" name="id" value={id} />
		<p id="known-{id}">{contact ? m.move_contact_switch() : m.move_contact_pick()}</p>
		<div class="chips" role="group" aria-labelledby="known-{id}">
			{#each contacts as other (other.id)}
				<button type="submit" name="pick" value={other.id} class="chip">{other.name}</button>
			{/each}
		</div>
	</form>
	{#if !contact}<p>{m.move_contact_or_new()}</p>{/if}
{/if}
<form
	method="POST"
	action="?/contact"
	use:enhance={send}
	class="contact-form"
	data-keep="contact-{id}"
	novalidate
>
	<input type="hidden" name="id" value={id} />
	<input type="hidden" name="contact_id" value={fresh ? '' : (contact?.id ?? '')} />
	{#if errors && Object.keys(errors).length === 0}
		<p class="error" role="alert">{m.error_generic()}</p>
	{/if}
	<label>
		{m.move_contact_name()}
		<input
			id="contact-name-{id}"
			name="name"
			defaultValue={values.name ?? ''}
			maxlength={MAX_CONTACT_NAME}
			autocomplete="off"
			aria-invalid={errors?.name ? true : undefined}
			aria-describedby={errors?.name ? `contact-name-error-${id}` : undefined}
		/>
	</label>
	{#if errors?.name}
		<p class="error" role="alert" id="contact-name-error-{id}">{textError[errors.name]()}</p>
	{/if}
	<label>
		{m.move_contact_phone()}
		<input
			id="contact-phone-{id}"
			name="phone"
			type="tel"
			defaultValue={values.phone ? formatPhone(values.phone) : ''}
			autocomplete="off"
			aria-invalid={errors?.phone ? true : undefined}
			aria-describedby={errors?.phone ? `contact-phone-error-${id}` : undefined}
		/>
	</label>
	{#if errors?.phone}
		<p class="error" role="alert" id="contact-phone-error-{id}">
			{phoneError[errors.phone]()}
		</p>
	{/if}
	<label>
		{m.move_contact_email()}
		<input
			id="contact-email-{id}"
			name="email"
			type="email"
			defaultValue={values.email ?? ''}
			maxlength={MAX_CONTACT_EMAIL}
			autocomplete="off"
			autocapitalize="off"
			aria-invalid={errors?.email ? true : undefined}
			aria-describedby={errors?.email ? `contact-email-error-${id}` : undefined}
		/>
	</label>
	{#if errors?.email}
		<p class="error" role="alert" id="contact-email-error-{id}">
			{m.move_contact_error_email()}
		</p>
	{/if}
	<label>
		{m.move_contact_role()}
		<input
			name="role"
			defaultValue={values.role ?? ''}
			maxlength={MAX_CONTACT_ROLE}
			autocomplete="off"
			aria-invalid={errors?.role ? true : undefined}
			aria-describedby={errors?.role ? `contact-role-error-${id}` : undefined}
		/>
	</label>
	{#if errors?.role}
		<p class="error" role="alert" id="contact-role-error-{id}">{textError[errors.role]()}</p>
	{/if}
	<p class="hint">{m.move_contact_private()}</p>
	<div class="ends">
		<button type="submit" class="secondary">{m.move_save()}</button>
		{#if oncancel}
			<button type="button" class="secondary" onclick={oncancel}>{m.nav_cancel()}</button>
		{/if}
		{#if contact}
			{#if !fresh}
				<button type="button" class="link tap" onclick={startOver}>
					{m.move_contact_new()}
				</button>
			{/if}
			<button type="submit" name="pick" value="none" class="link tap">
				{m.move_contact_remove()}
			</button>
		{/if}
	</div>
</form>

<style>
	p {
		margin: 0 0 0.35rem;
	}

	form {
		margin: 0;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.contact-form label {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.2rem;
	}

	.contact-form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		max-width: 24rem;
		margin: 0 0 0.75rem;
	}

	.contact-form p {
		margin: -0.25rem 0 0;
	}

	/* Apart also when they wrap: one of them deletes. */
	.ends {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem 1.5rem;
	}

	.hint {
		font-size: 0.875rem;
		color: var(--color-muted);
	}
</style>
