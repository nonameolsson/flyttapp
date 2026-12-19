<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import type { CostField } from '#lib/costs.ts';
	import { formatNumber, formatRent } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The estimates save as each field is left (spec 7.2, 7.5).
	const save = new Autosave();

	let answer = $derived<Record<string, unknown> | null | undefined>(
		save.answer === undefined ? form : save.answer
	);
	let errors = $derived<Partial<Record<CostField, true>>>(
		(answer && 'errors' in answer && (answer.errors as Partial<Record<CostField, true>>)) || {}
	);

	const stored: Record<CostField, number> = $derived({
		cost_electricity_per_m2: data.costs.electricityPerM2,
		cost_heating_per_m2: data.costs.heatingPerM2,
		cost_water_month: data.costs.waterMonth,
		cost_internet_month: data.costs.internetMonth,
		cost_other_month: data.costs.otherMonth,
		income_multiple: data.costs.incomeMultiple,
		move_in_deposit_months: data.costs.depositMonths,
		move_in_moving_help: data.costs.movingHelp,
		move_in_other: data.costs.moveInOther
	});

	/** What a post without JavaScript sent back, otherwise the stored value. */
	function value(name: CostField): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? formatNumber(stored[name]);
	}
</script>

<svelte:head>
	<title>{m.household_nav_costs()} · {m.household_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet field(name: CostField, label: string, unit: string, hint?: string)}
	{@const id = `c-${name}`}
	<div class="field">
		<label for={id}>{label}<span class="visually-hidden"> ({unit})</span></label>
		<span class="unit-input">
			<input
				{id}
				{name}
				inputmode="decimal"
				autocomplete="off"
				class="figure has-unit"
				defaultValue={value(name)}
				aria-invalid={errors[name] ? true : undefined}
				aria-describedby={[hint ? `h-${name}` : null, errors[name] ? `e-${name}` : null]
					.filter(Boolean)
					.join(' ') || undefined}
			/>
			<span class="unit" aria-hidden="true">{unit}</span>
		</span>
		{#if hint}<p class="muted small" id="h-{name}">{hint}</p>{/if}
		{#if errors[name]}
			<p class="field-error" id="e-{name}">{m.costs_error_number()}</p>
		{/if}
	</div>
{/snippet}

<h1>{m.household_nav_costs()}</h1>
<p class="intro">{m.costs_intro()}</p>

<form method="POST" action="?/save" novalidate use:enhance={save.submit} {@attach save.form}>
	<section class="card" aria-labelledby="costs-estimates-title">
		<h2 id="costs-estimates-title">{m.costs_estimates_title()}</h2>
		<p class="muted small">{m.costs_estimates_note()}</p>
		<div class="pair">
			{@render field(
				'cost_electricity_per_m2',
				m.costs_electricity(),
				m.unit_sek_m2_month(),
				m.costs_electricity_hint()
			)}
			{@render field(
				'cost_heating_per_m2',
				m.costs_heating(),
				m.unit_sek_m2_month(),
				m.costs_heating_hint()
			)}
		</div>
		<div class="pair">
			{@render field('cost_water_month', m.costs_water(), m.unit_sek_month())}
			{@render field('cost_internet_month', m.costs_internet(), m.unit_sek_month())}
		</div>
		{@render field('cost_other_month', m.costs_other(), m.unit_sek_month(), m.costs_other_hint())}
		<p class="muted small">{m.costs_commute_later()}</p>
	</section>

	<section class="card" aria-labelledby="costs-move-in-title">
		<h2 id="costs-move-in-title">{m.costs_move_in_title()}</h2>
		<p class="muted small">{m.costs_move_in_note()}</p>
		{@render field(
			'move_in_deposit_months',
			m.costs_deposit_months(),
			m.unit_rents(),
			m.costs_deposit_months_hint()
		)}
		<div class="pair">
			{@render field(
				'move_in_moving_help',
				m.costs_moving_help(),
				m.unit_sek(),
				m.costs_moving_help_hint()
			)}
			{@render field(
				'move_in_other',
				m.costs_move_in_other(),
				m.unit_sek(),
				m.costs_move_in_other_hint()
			)}
		</div>
	</section>

	<section class="card" aria-labelledby="costs-income-title">
		<h2 id="costs-income-title">{m.costs_income_title()}</h2>
		{@render field(
			'income_multiple',
			m.costs_income_multiple(),
			'×',
			m.costs_income_multiple_hint()
		)}
		{#if data.rentLimit !== null}
			<p class="readback">
				{m.costs_income_readback({
					times: formatNumber(data.costs.incomeMultiple),
					limit: formatRent(data.rentLimit)
				})}
			</p>
		{:else}
			<p class="muted small">
				{m.rent_check_no_income()}
				<a href={resolve('/(app)/finances')}>{m.rent_check_no_income_link()}</a>
			</p>
		{/if}
		<p class="muted small">{m.costs_income_private()}</p>
	</section>

	<div class="save-row">
		<SaveState {save} />
		<noscript><button type="submit">{m.costs_save()}</button></noscript>
	</div>
</form>
