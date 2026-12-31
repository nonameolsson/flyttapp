<script lang="ts">
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import type { CostField } from '#lib/costs.ts';
	import { keptOpen } from '#lib/kept-open.ts';
	import { formatNumber } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * "Justera" beside a home's costs (spec 7.2, 7.5): the household's
	 * estimates, which every home is worked out with. A field saves as it is
	 * left, and the figures above follow.
	 */
	let {
		fields,
		note,
		form
	}: {
		fields: { name: CostField; label: string; unit: string; value: number; hint?: string }[];
		/** What these estimates are used for, under "they apply to every home". */
		note?: string;
		/** The page's answer to a post without JavaScript. */
		form: object | null;
	} = $props();

	const save = new Autosave();
	const stayOpen = keptOpen();

	let answer = $derived<object | null | undefined>(save.answer === undefined ? form : save.answer);
	let errors = $derived<Partial<Record<CostField, true>>>(
		(answer && 'errors' in answer && (answer.errors as Partial<Record<CostField, true>>)) || {}
	);
	let wrong = $derived(fields.some((field) => errors[field.name]));

	/** What a post without JavaScript sent back, otherwise the stored value. */
	function value(name: CostField, stored: number): string {
		const typed =
			form && 'values' in form
				? (form.values as Partial<Record<string, string>> | undefined)?.[name]
				: undefined;
		return typed ?? formatNumber(stored);
	}
</script>

<details class="cost-adjust" open={stayOpen('costs', wrong)}>
	<summary>{m.cost_adjust()}</summary>
	<form method="POST" action="?/costs" novalidate use:enhance={save.submit} {@attach save.form}>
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
			<noscript><button type="submit" class="secondary">{m.costs_save()}</button></noscript>
		</div>
	</form>
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		width: fit-content;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 700;
	}

	form {
		display: grid;
		gap: 0.75rem;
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
