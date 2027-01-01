<script lang="ts">
	import { tick, untrack } from 'svelte';

	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import type { CostField } from '#lib/costs.ts';
	import { formatNumber } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * "Justera" beside a home's costs (spec 7.2, 7.5): the household's
	 * estimates, which every home is worked out with. A field saves as it is
	 * left, and the figures above follow.
	 */
	let {
		about,
		fields,
		note,
		form
	}: {
		/** Which costs, for a screen reader: the page has two of these. */
		about: string;
		fields: { name: CostField; label: string; unit: string; value: number; hint?: string }[];
		/** What these estimates are used for, under "they apply to every home". */
		note?: string;
		/** The page's answer to a post without JavaScript. */
		form: object | null;
	} = $props();

	const save = new Autosave();

	let answer = $derived<object | null | undefined>(save.answer === undefined ? form : save.answer);
	let errors = $derived<Partial<Record<CostField, true>>>(
		(answer && 'errors' in answer && (answer.errors as Partial<Record<CostField, true>>)) || {}
	);
	let wrong = $derived(fields.some((field) => errors[field.name]));

	// A button and not a fold: this stands in a fold that is in a row already.
	const uid = $props.id();
	let adjusting = $state(untrack(() => wrong));
	let opener = $state<HTMLButtonElement>();
	let label = $derived(adjusting ? m.message_ai_fields_done() : m.cost_adjust());
	// A field that was not saved is never out of sight.
	$effect.pre(() => {
		if (wrong) adjusting = true;
	});

	/** Back to the figures, which the fields have changed. */
	async function done() {
		adjusting = false;
		await tick();
		opener?.scrollIntoView({ block: 'center' });
		opener?.focus({ preventScroll: true });
	}

	/** What a post without JavaScript sent back, otherwise the stored value. */
	function value(name: CostField, stored: number): string {
		const typed =
			form && 'values' in form
				? (form.values as Partial<Record<string, string>> | undefined)?.[name]
				: undefined;
		return typed ?? formatNumber(stored);
	}
</script>

<div class="cost-adjust">
	<button
		type="button"
		class="secondary"
		aria-expanded={adjusting}
		aria-controls={uid}
		aria-label={`${label}: ${about}`}
		bind:this={opener}
		onclick={() => (adjusting = !adjusting)}
	>
		{label}
	</button>
	<form
		method="POST"
		action="?/costs"
		novalidate
		id={uid}
		hidden={!adjusting}
		use:enhance={save.submit}
		{@attach save.form}
	>
		<p class="muted small">{m.cost_adjust_note()}{note ? ` ${note}` : ''}</p>
		<div class="fields">
			{#each fields as field (field.name)}
				{@const id = `c-${field.name}`}
				<div class="field">
					<label for={id}>{field.label}<span class="visually-hidden"> ({field.unit})</span></label>
					<span class="unit-input">
						<input
							{id}
							name={field.name}
							inputmode="decimal"
							autocomplete="off"
							class="figure has-unit"
							defaultValue={value(field.name, field.value)}
							aria-invalid={errors[field.name] ? true : undefined}
							aria-describedby={[
								field.hint ? `h-${field.name}` : null,
								errors[field.name] ? `e-${field.name}` : null
							]
								.filter(Boolean)
								.join(' ') || undefined}
						/>
						<span class="unit" aria-hidden="true">{field.unit}</span>
					</span>
					{#if field.hint}<p class="muted small" id="h-{field.name}">{field.hint}</p>{/if}
					{#if errors[field.name]}
						<p class="field-error" id="e-{field.name}">{m.costs_error_number()}</p>
					{/if}
				</div>
			{/each}
		</div>
		<div class="save-row">
			<SaveState {save} />
			{#if fields.length > 1}
				<!-- Again, where the last field is left: the one above is off the screen by then. -->
				<button
					type="button"
					class="secondary last"
					aria-label={`${label}: ${about}`}
					onclick={done}
				>
					{label}
				</button>
			{/if}
			<noscript><button type="submit" class="secondary">{m.costs_save()}</button></noscript>
		</div>
	</form>
</div>

<style>
	.cost-adjust {
		margin-top: 0.75rem;
	}

	button {
		min-height: 2.75rem;
	}

	button + form {
		margin-top: 0.75rem;
	}

	form {
		display: grid;
		gap: 0.75rem;
	}

	form[hidden] {
		display: none;
	}

	/* Without JavaScript the button does nothing, so the fields are there from the start. */
	@media (scripting: none) {
		button[aria-expanded],
		.last {
			display: none;
		}

		form[hidden] {
			display: grid;
		}
	}

	form p {
		margin: 0;
	}

	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
		gap: 0.75rem;
		align-items: start;
	}
</style>
