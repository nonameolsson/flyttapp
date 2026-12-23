<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { m } from '#lib/paraglide/messages.js';
	import { formatRent } from '#lib/listings/labels.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import {
		SECOND_HAND_WISHES,
		SETTINGS_LIMITS,
		type SearchInput,
		type SecondHandInput,
		type SettingsErrors,
		type SettingsProblem,
		type Weights
	} from '#lib/preferences.ts';
	import DescribeWishes from '#lib/wishes/DescribeWishes.svelte';
	import { formValue, type DescribedWishes } from '#lib/wishes/describe.ts';
	import { rentCutoff } from '#lib/scoring.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const FORM_ID = 'search-form';
	type Field = keyof SearchInput | keyof SecondHandInput;

	let prefs = $derived(data.preferences);
	// Distance counts from the nearest centre of the household's search areas (spec 7.10).
	let areaNames = $derived(data.areas.map((area) => area.name).join(', '));
	let radiusLabel = $derived(
		data.areas.length === 1
			? m.settings_radius({ area: data.areas[0].name })
			: m.settings_radius_nearest()
	);
	// The wishes save as each field is set or left.
	const save = new Autosave({
		refresh: false,
		onResult: (result) => {
			// Weights from a description go with one save; after it they are the saved ones.
			if (result.type === 'success') describedWeights = {};
		}
	});

	/** Weights from a used description proposal, sent with the next save (issue #158). */
	let describedWeights = $state<Partial<Weights>>({});

	/** The latest answer: from this visit's saves, or from a form post without JavaScript. */
	let answer = $derived<Record<string, unknown> | null | undefined>(
		save.answer === undefined ? form : save.answer
	);
	let errors = $derived<SettingsErrors>(
		(answer && 'errors' in answer && (answer.errors as SettingsErrors)) || {}
	);
	/**
	 * The value the user typed if a post without JavaScript failed, otherwise the
	 * stored value. Autosave answers are left out on purpose: the fields already
	 * hold what was typed, and an answer arriving late would overwrite an edit
	 * made since.
	 */
	function value(name: string, stored: string | number | null): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? (stored === null ? '' : String(stored));
	}

	const labels: Record<Field, () => string> = {
		rent_min: () => m.settings_rent_min(),
		rent_max: () => m.settings_rent_max(),
		over_budget_pct: () => m.settings_over_budget(),
		include_utilities: () => m.settings_include_utilities(),
		radius_km: () => radiusLabel,
		rooms_min: () => m.settings_rooms_min(),
		rooms_max: () => m.settings_rooms_max(),
		target_move_in: () => m.settings_move_in(),
		second_hand: () => m.settings_second_hand(),
		second_hand_min_months: () => m.settings_second_hand_months()
	};

	const secondHandLabel = {
		yes: () => m.settings_second_hand_yes(),
		no: () => m.settings_second_hand_no(),
		min_months: () => m.settings_second_hand_at_least()
	};
	/** The number belongs to the last answer: typing one there picks it. */
	function pickMinMonths() {
		const answer = sheet?.elements.namedItem('second_hand');
		if (answer instanceof RadioNodeList) answer.value = 'min_months';
	}
	/** Under another answer a bad number is not saved, so it must not stay in the field. */
	function dropBadMonths() {
		const field = sheet?.elements.namedItem('second_hand_min_months');
		if (!(field instanceof HTMLInputElement)) return;
		const months = Number(field.value);
		const { min, max } = SETTINGS_LIMITS.second_hand_min_months;
		if (!Number.isInteger(months) || months < min || months > max) {
			field.value = String(prefs.second_hand_min_months);
		}
	}

	function errorText(field: Field, problem: SettingsProblem): string {
		switch (field) {
			case 'rent_min':
				return m.settings_error_rent();
			case 'rent_max':
				return problem === 'below_min' ? m.settings_error_rent_below() : m.settings_error_rent();
			case 'over_budget_pct':
				return m.settings_error_pct();
			case 'radius_km':
				return m.settings_error_radius();
			case 'rooms_min':
				return m.settings_error_rooms();
			case 'rooms_max':
				return problem === 'below_min' ? m.settings_error_rooms_below() : m.settings_error_rooms();
			case 'second_hand':
				return m.settings_error_second_hand();
			case 'second_hand_min_months':
				return m.settings_error_second_hand_months();
			default:
				return m.settings_error_date();
		}
	}

	// Fields in page order, so the error list and focus follow the page.
	const ORDER: Field[] = [
		'rent_min',
		'rent_max',
		'over_budget_pct',
		'rooms_min',
		'rooms_max',
		'radius_km',
		'target_move_in',
		'second_hand',
		'second_hand_min_months'
	];
	let invalidFields = $derived(ORDER.filter((field) => errors[field]));

	// --- What the form holds right now, for the rent cutoff readback ---

	let sheet: HTMLFormElement | undefined = $state();
	let current = $state<Record<string, string>>({});

	function read() {
		if (!sheet) return;
		const values = new FormData(sheet);
		current = Object.fromEntries(
			[...values].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
		);
	}

	onMount(read);

	/** Puts a checked proposal in the fields and saves it, as if the member had typed it. */
	async function applyDescribed(described: DescribedWishes) {
		if (!sheet) return;
		for (const [name, stored] of Object.entries(described.search)) {
			const element = sheet.elements.namedItem(name);
			if (!(element instanceof HTMLInputElement)) continue;
			const value = formValue(name as keyof SearchInput, stored);
			if (element.type === 'checkbox') element.checked = value === 'on';
			else element.value = value;
		}
		describedWeights = { ...described.weights };
		await tick();
		read();
		save.save();
	}

	// Leaving with a field the server refused would lose it: ask first.
	beforeNavigate((navigation) => {
		if (save.status !== 'invalid' && save.status !== 'failed') return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (navigation.type === 'leave') return navigation.cancel();
		if (!confirm(m.settings_leave_confirm())) navigation.cancel();
	});
	// --- Readback figures (spec 6: the price cutoff is rent_max plus the allowance) ---

	function whole(raw: string | undefined): number | null {
		const cleaned = (raw ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
		if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
		return Number(cleaned);
	}

	let read_ = $derived({
		rentMin: whole(current.rent_min ?? value('rent_min', prefs.rent_min)),
		rentMax: whole(current.rent_max ?? value('rent_max', prefs.rent_max)),
		pct: whole(current.over_budget_pct ?? value('over_budget_pct', prefs.over_budget_pct)),
		roomsMin: whole(current.rooms_min ?? value('rooms_min', prefs.rooms_min)),
		roomsMax: whole(current.rooms_max ?? value('rooms_max', prefs.rooms_max)),
		km: whole(current.radius_km ?? value('radius_km', prefs.radius_km)),
		moveIn: current.target_move_in ?? value('target_move_in', prefs.target_move_in)
	});

	/** The answer about second-hand homes in words, with what it cannot judge. */
	let secondHandReadback = $derived.by(() => {
		const answer = current.second_hand ?? value('second_hand', prefs.second_hand);
		if (answer === 'yes') return m.settings_second_hand_readback_yes();
		if (answer === 'no') return m.settings_second_hand_readback_no();
		const months = whole(
			current.second_hand_min_months ??
				value('second_hand_min_months', prefs.second_hand_min_months)
		);
		const { min, max } = SETTINGS_LIMITS.second_hand_min_months;
		return months !== null && Number.isInteger(months) && months >= min && months <= max
			? m.settings_second_hand_readback_months({ months })
			: null;
	});

	let cap = $derived(
		read_.rentMax !== null && read_.pct !== null
			? rentCutoff({ rent_max: read_.rentMax, over_budget_pct: read_.pct })
			: null
	);

	// The slip comes into view while a save runs, just after, and while something needs fixing.
	let saveInView = $derived(
		save.status === 'saving' || save.status === 'invalid' || save.status === 'failed' || save.fresh
	);
</script>

<svelte:head>
	<title>{m.search_nav_wishes()} · {m.search_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet field(
	name: Field,
	stored: string | number | null,
	options: { unit?: string; inputmode?: 'numeric' | 'decimal'; type?: 'text' | 'date' | 'time' }
)}
	{@const problem = errors[name]}
	<div class="field">
		<label for="f-{name}">
			{labels[name]()}{#if options.unit}<span class="visually-hidden"> ({options.unit})</span>{/if}
		</label>
		<span class="unit-input">
			<input
				id="f-{name}"
				{name}
				type={options.type ?? 'text'}
				inputmode={options.inputmode}
				autocomplete="off"
				class="figure"
				class:has-unit={options.unit}
				defaultValue={value(name, stored)}
				aria-invalid={problem ? true : undefined}
				aria-describedby={problem ? `e-${name}` : undefined}
				form={FORM_ID}
			/>
			{#if options.unit}<span class="unit" aria-hidden="true">{options.unit}</span>{/if}
		</span>
		{#if problem}<p class="field-error" id="e-{name}">{errorText(name, problem)}</p>{/if}
	</div>
{/snippet}

<h1>{m.search_nav_wishes()}</h1>
<p class="intro">{m.search_wishes_intro()}</p>

{#if data.describe}
	<DescribeWishes mode="save" class="card" onapply={applyDescribed} />
{/if}

<!--
	One form for the wishes. The form wraps the card, and fields outside the
	<form> join it with form="search-form".
-->
<div class="settings-sheet" oninput={read} onchange={read} {@attach save.watch}>
	<form
		id={FORM_ID}
		method="POST"
		action="?/save"
		novalidate
		bind:this={sheet}
		use:enhance={save.submit}
		{@attach save.form}
	>
		{#each Object.entries(describedWeights) as [name, weight] (name)}
			<input type="hidden" {name} value={weight} />
		{/each}
	</form>

	<section class="card" aria-label={m.search_nav_wishes()}>
		<div class="pair">
			{@render field('rent_min', prefs.rent_min, {
				unit: m.unit_sek_month(),
				inputmode: 'numeric'
			})}
			{@render field('rent_max', prefs.rent_max, {
				unit: m.unit_sek_month(),
				inputmode: 'numeric'
			})}
		</div>
		<div class="pair">
			{@render field('over_budget_pct', prefs.over_budget_pct, {
				unit: m.unit_percent(),
				inputmode: 'numeric'
			})}
		</div>
		{#if cap !== null}
			<p class="readback">
				{m.settings_over_budget_readback({ rent: formatRent(cap) })}
			</p>
		{/if}
		<label class="checkbox">
			<input
				type="checkbox"
				name="include_utilities"
				form={FORM_ID}
				defaultChecked={form && 'values' in form && form.values
					? form.values.include_utilities === 'on'
					: prefs.include_utilities}
			/>
			{m.settings_include_utilities()}
		</label>

		<hr class="perforation" />

		<div class="pair">
			{@render field('rooms_min', prefs.rooms_min, { inputmode: 'numeric' })}
			{@render field('rooms_max', prefs.rooms_max, { inputmode: 'numeric' })}
		</div>
		{@render field('radius_km', prefs.radius_km, { unit: m.unit_km(), inputmode: 'decimal' })}
		{#if data.areas.length > 0}
			<p class="readback">
				{#if data.areas.length > 1}{m.search_radius_areas({ areas: areaNames })}{/if}
				<a href={resolve('/(app)/search/areas')}>{m.search_change_areas()}</a>
			</p>
		{/if}
		{@render field('target_move_in', prefs.target_move_in, { type: 'date' })}

		<hr class="perforation" />

		<fieldset
			class="second-hand"
			aria-describedby={errors.second_hand_min_months ? 'e-second_hand_min_months' : undefined}
		>
			<legend>{labels.second_hand()}</legend>
			{#each SECOND_HAND_WISHES as option (option)}
				<div class="choice">
					<label class="checkbox">
						<input
							type="radio"
							id={value('second_hand', prefs.second_hand) === option ? 'f-second_hand' : undefined}
							name="second_hand"
							value={option}
							form={FORM_ID}
							defaultChecked={value('second_hand', prefs.second_hand) === option}
							onchange={option === 'min_months' ? undefined : dropBadMonths}
						/>
						{secondHandLabel[option]()}
					</label>
					{#if option === 'min_months'}
						<span class="unit-input months">
							<input
								id="f-second_hand_min_months"
								name="second_hand_min_months"
								type="text"
								inputmode="numeric"
								autocomplete="off"
								class="figure has-unit"
								maxlength={String(SETTINGS_LIMITS.second_hand_min_months.max).length}
								aria-label={labels.second_hand_min_months()}
								aria-invalid={errors.second_hand_min_months ? true : undefined}
								aria-describedby={errors.second_hand_min_months
									? 'e-second_hand_min_months'
									: undefined}
								defaultValue={value('second_hand_min_months', prefs.second_hand_min_months)}
								form={FORM_ID}
								oninput={pickMinMonths}
							/>
							<span class="unit" aria-hidden="true">{m.unit_months()}</span>
						</span>
					{/if}
				</div>
			{/each}
			{#if errors.second_hand_min_months}
				<p class="field-error" id="e-second_hand_min_months">
					{errorText('second_hand_min_months', errors.second_hand_min_months)}
				</p>
			{/if}
			<p class="readback" aria-live="polite">{secondHandReadback}</p>
		</fieldset>
		<p class="muted small hidden-note">{m.settings_hidden_note()}</p>
	</section>

	<!-- Saving needs no button: the slip comes into view while a save runs or needs a fix. -->
	<div class="save-bar" class:floating={saveInView}>
		{#if invalidFields.length}
			<div class="warning save-errors" role="alert">
				<p>{m.settings_invalid()}</p>
				<ul>
					{#each invalidFields as name (name)}
						<li><a href="#f-{name}">{labels[name]()}</a></li>
					{/each}
				</ul>
			</div>
		{:else}
			<SaveState {save} />
		{/if}
		<noscript>
			<button type="submit" form={FORM_ID}>{m.settings_save()}</button>
		</noscript>
	</div>
</div>

<style>
	.hidden-note {
		max-width: 65ch;
	}

	.second-hand {
		display: grid;
		gap: 0.25rem;
		/* A fieldset is as wide as its content unless told otherwise. */
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	/* A question like the labels around it, not the heading a legend is elsewhere. */
	.second-hand legend {
		margin-bottom: 0.25rem;
		padding: 0;
		font-size: 1rem;
		letter-spacing: 0.02em;
		text-transform: none;
	}

	.choice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
	}

	/* Beside its answer, so the two read as one sentence; on its own line, indented. */
	.months {
		width: min(7rem, 100% - 2rem);
		margin-inline-start: 2rem;
	}

	.choice .checkbox + .months {
		margin-inline-start: 0;
	}

	/* Two digits and a short unit fit side by side in less than other figures
	   need. Narrower still (large text), the unit goes under, as elsewhere. */
	@container unit-input (min-width: 6rem) {
		.months input.has-unit {
			padding-right: 3rem;
		}

		.months .unit {
			position: absolute;
			transform: translateY(-50%);
		}
	}

	/* A number under another answer does not count, and looks it. */
	.choice:not(:has(input[type='radio']:checked)) .figure {
		color: var(--color-muted);
		border-style: dashed;
	}
</style>
