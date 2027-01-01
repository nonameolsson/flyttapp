<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { DEFAULT_NOTICE_MONTHS, MAX_NOTICE_MONTHS, type PlanErrors } from '#lib/move-plan.ts';

	/**
	 * Makes a moving plan (spec 7.19): the move-in date, and for each member
	 * whether they rent today and their notice period. Members who share a home
	 * answer once.
	 */
	let {
		listingId,
		members,
		suggested,
		values = null,
		errors = {}
	}: {
		listingId: string;
		/** The signed-in member first. */
		members: { id: string; name: string }[];
		/** The listing's own move-in date, when it is still ahead. */
		suggested: string | null;
		/** What the member typed when the form came back with errors. */
		values?: Record<string, string> | null;
		errors?: PlanErrors;
	} = $props();

	let sameHome = $state(untrack(() => values?.same_home === 'on'));
	let rents = $state<Record<string, string>>(
		untrack(() => Object.fromEntries(members.map(({ id }) => [id, values?.[`rents-${id}`] ?? ''])))
	);
	/** The plan takes the form's place: on to its heading. */
	const create: SubmitFunction = (input) => {
		const answer = kept()(input);
		return async (outcome) => {
			const { result } = outcome;
			if (result.type !== 'redirect') return (await answer)?.(outcome);
			// In this entry's place: a step back then leaves the plan, not for the form it was.
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved on the server
			await goto(result.location, { replaceState: true, invalidateAll: true });
			void refocus(() => document.getElementById('move-title'));
		};
	};
	const asked = $derived(sameHome ? members.slice(0, 1) : members);

	function question(member: { name: string }, index: number): string {
		if (sameHome) return m.move_form_rents_shared();
		return index === 0 ? m.move_form_rents_you() : m.move_form_rents_other({ name: member.name });
	}
</script>

<form method="POST" action="?/create" use:enhance={create} class="plan-form">
	<input type="hidden" name="listing" value={listingId} />
	<label>
		{m.move_form_date()}
		<input
			type="date"
			name="move_in_on"
			defaultValue={values?.move_in_on ?? suggested ?? ''}
			required
			aria-invalid={errors.move_in_on ? true : undefined}
			aria-describedby={errors.move_in_on
				? 'move-in-error'
				: suggested
					? 'move-in-hint'
					: undefined}
		/>
	</label>
	{#if errors.move_in_on}
		<p class="error" role="alert" id="move-in-error">
			{errors.move_in_on === 'required' ? m.move_error_date_required() : m.move_error_date()}
		</p>
	{:else if suggested}
		<p class="hint" id="move-in-hint">{m.move_form_date_suggested()}</p>
	{/if}

	<label>
		{m.move_form_contract()}
		<input
			type="date"
			name="contract_on"
			defaultValue={values?.contract_on ?? ''}
			aria-invalid={errors.contract_on ? true : undefined}
			aria-describedby={errors.contract_on ? 'contract-error' : undefined}
		/>
	</label>
	{#if errors.contract_on}
		<p class="error" role="alert" id="contract-error">{m.move_error_day()}</p>
	{/if}

	{#if members.length > 1}
		<label class="checkbox">
			<input type="checkbox" name="same_home" bind:checked={sameHome} />
			{m.move_form_same_home()}
		</label>
	{/if}

	{#each asked as member, i (member.id)}
		{@const rentsError = errors.rents?.includes(member.id)}
		{@const noticeError = errors.notice?.includes(member.id)}
		<fieldset aria-describedby={rentsError ? `rents-error-${member.id}` : undefined}>
			<legend>{question(member, i)}</legend>
			<div class="answers">
				<label class="checkbox">
					<input
						type="radio"
						name="rents-{member.id}"
						value="yes"
						required
						bind:group={rents[member.id]}
					/>
					{m.move_form_yes()}
				</label>
				<label class="checkbox">
					<input
						type="radio"
						name="rents-{member.id}"
						value="no"
						required
						bind:group={rents[member.id]}
					/>
					{m.move_form_no()}
				</label>
			</div>
			{#if rentsError}
				<p class="error" role="alert" id="rents-error-{member.id}">{m.move_error_rents()}</p>
			{/if}
			<!-- Stays in the page without JavaScript, where a "no" ignores it. -->
			{#if rents[member.id] !== 'no'}
				<label>
					{m.move_form_notice()}
					<input
						type="number"
						name="notice-{member.id}"
						min="1"
						max={MAX_NOTICE_MONTHS}
						inputmode="numeric"
						class="months"
						defaultValue={values?.[`notice-${member.id}`] ?? DEFAULT_NOTICE_MONTHS}
						aria-invalid={noticeError ? true : undefined}
						aria-describedby="notice-hint-{member.id}"
					/>
				</label>
				<p class={noticeError ? 'error' : 'hint'} id="notice-hint-{member.id}">
					{noticeError ? m.move_error_notice() : m.move_form_notice_hint()}
				</p>
			{/if}
		</fieldset>
	{/each}

	<button type="submit">{m.move_create()}</button>
</form>

<style>
	.plan-form {
		display: grid;
		gap: 0.75rem;
		max-width: 36rem;
		margin: 0;
	}

	.plan-form > label:not(.checkbox),
	fieldset > label {
		display: grid;
		gap: 0.2rem;
	}

	fieldset {
		display: grid;
		gap: 0.5rem;
		min-width: 0;
		margin: 0;
	}

	.answers {
		display: flex;
		gap: 0 1.5rem;
	}

	label.checkbox {
		align-items: center;
		min-height: 2.75rem;
	}

	label.checkbox input {
		margin-top: 0;
	}

	.months {
		max-width: 7rem;
	}

	.hint {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	.hint,
	.error {
		margin: -0.35rem 0 0;
	}

	button {
		justify-self: start;
	}
</style>
