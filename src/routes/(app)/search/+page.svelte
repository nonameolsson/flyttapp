<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { formatNumber, formatRent } from '#lib/listings/labels.ts';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import { saveOnLeaving } from '#lib/autosave/leaving.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { slipSize } from '#lib/autosave/slip-size.ts';
	import { refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import {
		SECOND_HAND_WISHES,
		SETTINGS_LIMITS,
		type SearchInput,
		type SecondHandInput,
		parseSearchForm,
		WEIGHT_FIELDS,
		type SettingsErrors,
		type SettingsProblem,
		type Weights
	} from '#lib/preferences.ts';
	import { todayIn } from '#lib/queues.ts';
	import DescribeWishes from '#lib/wishes/DescribeWishes.svelte';
	import { formValue, parseWeightOverrides, type DescribedWishes } from '#lib/wishes/describe.ts';
	import {
		countShown,
		moveInPassed,
		pairOf,
		unsentWeights,
		WISH_PAIRS,
		type WishPair
	} from '#lib/wishes/wishes.ts';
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
			// Weights from a description go with one save; after it they are the saved
			// ones, also when a field beside them was refused. The save answered may
			// have left before they came: then they go with the next one.
			if (result.type === 'success' || (result.type === 'failure' && result.status < 500)) {
				describedWeights = unsentWeights(describedWeights, sentWeights);
			}
		}
	});

	const submit: SubmitFunction = (input) => {
		sentWeights = parseWeightOverrides(input.formData) ?? {};
		return save.submit(input);
	};

	/** Weights from a used description proposal, sent with the next save (issue #158). */
	let describedWeights = $state<Partial<Weights>>({});
	/** The weights that went with the save that is running. */
	let sentWeights: Partial<Weights> = {};
	/** Weights from proposals used in this visit, over the ones the page came with. */
	let usedWeights = $state<Partial<Weights>>({});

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
	function value(name: Field, stored: string | number | null): string {
		const typed = form && 'values' in form ? form.values?.[name] : undefined;
		return typed ?? written(name, stored);
	}

	/** A value as its field shows it: figures as in the rest of the app ("11 000", "7,5"). */
	function written(name: Field, stored: (SearchInput & SecondHandInput)[Field]): string {
		return typeof stored === 'number'
			? formatNumber(stored)
			: formValue(name as keyof SearchInput, stored);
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
			case 'rent_max':
				if (problem === 'below_min') return m.settings_error_rent_below();
				if (problem === 'empty') return m.wishes_error_rent_empty();
				if (problem === 'too_high') {
					return m.wishes_error_rent_high({ max: formatRent(SETTINGS_LIMITS.rent.max) });
				}
				return m.settings_error_rent();
			case 'over_budget_pct':
				return m.settings_error_pct();
			case 'radius_km':
				return m.settings_error_radius();
			case 'rooms_min':
				return problem === 'half' ? m.wishes_error_rooms_half_min() : m.settings_error_rooms();
			case 'rooms_max':
				if (problem === 'below_min') return m.settings_error_rooms_below();
				return problem === 'half' ? m.wishes_error_rooms_half_max() : m.settings_error_rooms();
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

	/**
	 * The range being filled in, from one end to the other: that they don't fit
	 * together is not an error until the member has left both.
	 */
	let openPair = $state<WishPair | null>(null);
	let shownErrors = $derived<SettingsErrors>(
		Object.fromEntries(
			Object.entries(errors).filter(
				([field, problem]) => !(problem === 'below_min' && openPair && pairOf(field) === openPair)
			)
		)
	);
	let invalidFields = $derived(ORDER.filter((field) => shownErrors[field]));
	/** What the slip lists: a range once, by its first field that is wrong. */
	let listedFields = $derived(
		invalidFields.filter(
			(field, i) =>
				!invalidFields.slice(0, i).some((other) => heldLabel(other) === heldLabel(field))
		)
	);

	function fieldPair(target: EventTarget | null): WishPair | null {
		return target instanceof HTMLInputElement ? pairOf(target.name) : null;
	}

	function entered(event: FocusEvent) {
		const pair = fieldPair(event.target);
		if (pair === fieldPair(event.relatedTarget)) return;
		// Someone who comes back to a range that is wrong still needs to see why.
		const wrong = pair !== null && WISH_PAIRS[pair].some((field) => errors[field]);
		openPair = wrong ? null : pair;
	}

	function left(event: FocusEvent) {
		if (fieldPair(event.relatedTarget) === null) openPair = null;
	}

	const pairLabels: Record<WishPair, () => string> = {
		rent: () => m.wishes_rent_pair(),
		rooms: () => m.wishes_rooms_pair()
	};

	/** What the slip calls a field: both ends of a range are held back when one is wrong. */
	function heldLabel(field: Field): string {
		const pair = pairOf(field);
		return pair ? pairLabels[pair]() : labels[field]();
	}

	// --- What the form holds right now, for the lines beside the fields ---

	let sheet: HTMLFormElement | undefined = $state();
	/** The fields' values, read as the server reads them. One that is wrong keeps its last good value. */
	let typed = $state<Partial<SearchInput & SecondHandInput>>({});
	let wishes = $derived<SearchInput & SecondHandInput>({ ...prefs, ...typed });

	function read() {
		if (!sheet) return;
		typed = { ...typed, ...parseSearchForm(new FormData(sheet)).value };
	}

	onMount(read);

	/** Shows a figure as it was read once its field is left ("11.000 kr" becomes "11 000"). */
	function changed(event: Event) {
		read();
		const field = event.target;
		if (!sheet || !(field instanceof HTMLInputElement) || field.type !== 'text') return;
		const good = parseSearchForm(new FormData(sheet)).value;
		const pair = pairOf(field.name);
		for (const name of pair ? WISH_PAIRS[pair] : [field.name as Field]) {
			const value = good[name];
			const input = sheet.elements.namedItem(name);
			if (typeof value === 'number' && input instanceof HTMLInputElement) {
				input.value = written(name, value);
			}
		}
	}

	/** Puts a checked proposal in the fields and saves it, as if the member had typed it. */
	async function applyDescribed(described: DescribedWishes) {
		if (!sheet) return;
		for (const [name, stored] of Object.entries(described.search)) {
			const element = sheet.elements.namedItem(name);
			if (!(element instanceof HTMLInputElement)) continue;
			if (element.type === 'checkbox') element.checked = stored === true;
			else element.value = written(name as Field, stored);
		}
		describedWeights = { ...described.weights };
		usedWeights = { ...usedWeights, ...described.weights };
		await tick();
		read();
		save.save();
	}

	/** What a proposal is compared with. */
	function before(): { search: SearchInput; weights: Weights } {
		const weights = Object.fromEntries(
			WEIGHT_FIELDS.map((field) => [field, usedWeights[field] ?? prefs[field] ?? 0])
		) as Weights;
		return { search: { ...wishes }, weights };
	}

	/** Sets or clears the move-in date from a button, which then goes away. */
	function setMoveIn(date: string) {
		const field = sheet?.elements.namedItem('target_move_in');
		if (!(field instanceof HTMLInputElement)) return;
		field.value = date;
		read();
		save.save();
		void refocus(() => field);
	}

	/** The answer about second-hand homes in words, with what it cannot judge. */
	let secondHandReadback = $derived.by(() => {
		if (errors.second_hand_min_months) return null;
		if (wishes.second_hand === 'yes') return m.settings_second_hand_readback_yes();
		if (wishes.second_hand === 'no') return m.settings_second_hand_readback_no();
		return m.settings_second_hand_readback_months({ months: wishes.second_hand_min_months });
	});

	saveOnLeaving(save, (fields) => !parseSearchForm(fields).ok);

	// Spec 6: the price cutoff is the highest rent plus the allowance.
	let cap = $derived(rentCutoff(wishes));
	let today = $derived(todayIn(prefs.time_zone));
	let passed = $derived(moveInPassed(wishes.target_move_in, today));

	/** How many homes the limits leave, said where the save is confirmed. */
	let count = $derived(
		data.listings?.length
			? {
					total: String(data.listings.length),
					...countShown(data.listings, { ...prefs, ...wishes }, data.areas)
				}
			: null
	);

	const hidingLabel = {
		rent_max: () => m.wishes_hiding_rent(),
		radius_km: () => m.wishes_hiding_radius(),
		second_hand: () => m.wishes_hiding_second_hand()
	};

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
	options: {
		/** Shown in the field, so short; `unitName` is what a screen reader says. */
		unit?: string;
		unitName?: string;
		inputmode?: 'numeric' | 'decimal';
		type?: 'text' | 'date';
		/** The id of a note that stands elsewhere, about both ends of a range. */
		note?: string;
	},
	hint?: Snippet
)}
	{@const problem = shownErrors[name]}
	<div class="field">
		<label for="f-{name}">
			{labels[name]()}{#if options.unit}<span class="visually-hidden">
					({options.unitName ?? options.unit})
				</span>{/if}
		</label>
		<span class="unit-input short-unit">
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
				aria-describedby={[problem && `e-${name}`, hint && `h-${name}`, options.note]
					.filter(Boolean)
					.join(' ') || undefined}
				form={FORM_ID}
			/>
			{#if options.unit}<span class="unit" aria-hidden="true">{options.unit}</span>{/if}
		</span>
		{#if problem}<p class="field-error" id="e-{name}">{errorText(name, problem)}</p>{/if}
		{#if hint}<div class="hint" id="h-{name}">{@render hint()}</div>{/if}
	</div>
{/snippet}

<h1>{m.search_nav_wishes()}</h1>
<p class="intro">{m.search_wishes_intro()}</p>

{#if data.describe}
	<DescribeWishes
		mode="save"
		class="card"
		folded
		{before}
		owner={prefs.user_id}
		onapply={applyDescribed}
	/>
{/if}

{#snippet capHint()}{m.settings_over_budget_readback({ rent: formatRent(cap) })}{/snippet}

{#snippet radiusHint()}
	{m.wishes_radius_note()}
	{#if data.areas.length > 1}{m.search_radius_areas({ areas: areaNames })}{/if}
	{#if data.areas.length > 0}
		<a href={resolve('/(app)/search/areas')}>{m.search_change_areas()}</a>
	{/if}
{/snippet}

{#snippet moveInHint()}
	{#if passed}
		{m.wishes_move_in_passed()}
	{:else if !wishes.target_move_in}
		{m.wishes_move_in_empty()}
	{/if}
{/snippet}

{#snippet countLine()}
	{#if count && count.shown > 0}
		{m.wishes_count({ shown: String(count.shown), total: count.total })}
		<a href={resolve('/(app)')}>{m.wishes_show_homes()}</a>
	{:else if count}
		{m.wishes_count_none({ total: count.total })}
		{#if count.hiding}
			<a href="#f-{count.hiding}">
				{hidingLabel[count.hiding]()}
			</a>
		{/if}
	{/if}
{/snippet}

<!--
	One form for the wishes. The form wraps the card, and fields outside the
	<form> join it with form="search-form".
-->
<div
	class="settings-sheet"
	oninput={read}
	onchange={changed}
	onfocusin={entered}
	onfocusout={left}
	{@attach save.watch}
>
	<form
		id={FORM_ID}
		method="POST"
		action="?/save"
		novalidate
		bind:this={sheet}
		use:enhance={submit}
		{@attach save.form}
	>
		{#each Object.entries(describedWeights) as [name, weight] (name)}
			<input type="hidden" {name} value={weight} />
		{/each}
	</form>

	<section class="card wishes" aria-label={m.search_nav_wishes()}>
		<h2>{m.wishes_rent_title()}</h2>
		<div class="field">
			<div class="pair">
				{@render field('rent_min', prefs.rent_min, {
					unit: m.unit_sek(),
					unitName: m.unit_sek_month(),
					inputmode: 'numeric',
					note: 'h-rent'
				})}
				{@render field('rent_max', prefs.rent_max, {
					unit: m.unit_sek(),
					unitName: m.unit_sek_month(),
					inputmode: 'numeric'
				})}
			</div>
			<p class="hint" id="h-rent">{m.wishes_rent_min_note()}</p>
		</div>
		{@render field(
			'over_budget_pct',
			prefs.over_budget_pct,
			{ unit: m.unit_percent(), inputmode: 'numeric' },
			capHint
		)}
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

		<h2>{m.wishes_rest_title()}</h2>
		<div class="field">
			<div class="pair">
				{@render field('rooms_min', prefs.rooms_min, { inputmode: 'numeric', note: 'h-rooms' })}
				{@render field('rooms_max', prefs.rooms_max, { inputmode: 'numeric', note: 'h-rooms' })}
			</div>
			<p class="hint" id="h-rooms">{m.wishes_rooms_note()}</p>
		</div>
		{@render field(
			'radius_km',
			prefs.radius_km,
			{ unit: m.unit_km(), inputmode: 'decimal' },
			radiusHint
		)}
		{@render field(
			'target_move_in',
			prefs.target_move_in,
			{ type: 'date' },
			passed || !wishes.target_move_in ? moveInHint : undefined
		)}
		{#if passed}
			<div class="date-actions">
				<button type="button" class="secondary" onclick={() => setMoveIn('')}>
					{m.wishes_move_in_clear()}
				</button>
			</div>
		{/if}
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
			<p class="hint" aria-live="polite">{secondHandReadback}</p>
		</fieldset>
		<p class="hint">{m.settings_hidden_note()}</p>
	</section>

	<!-- Saving needs no button: the slip comes into view while a save runs or needs a fix. -->
	<div class="save-bar" class:floating={saveInView} {@attach slipSize}>
		{#if invalidFields.length}
			<div class="save-errors" role="alert">
				<p>{m.settings_invalid_rest()}</p>
				<ul>
					<!-- One reason fits beside its name; of several, each stands at its field. -->
					{#each listedFields as name (name)}
						<li>
							<a href="#f-{name}">{heldLabel(name)}</a>{#if invalidFields.length === 1}: {errorText(
									name,
									shownErrors[name]!
								)}{/if}
						</li>
					{/each}
				</ul>
			</div>
		{:else if save.status === 'invalid' && Object.keys(errors).length > 0}
			<p class="save-status" role="status">{m.wishes_pair_waiting()}</p>
		{:else}
			<SaveState
				{save}
				saved={count ? `${m.autosave_saved()}.` : m.autosave_saved()}
				more={count ? countLine : undefined}
			/>
		{/if}
		<noscript>
			<button type="submit" form={FORM_ID}>{m.settings_save()}</button>
		</noscript>
	</div>
</div>

<style>
	/* A field and what is said about it stay close; the next one stands apart. */
	.settings-sheet .wishes {
		gap: 1.25rem;
	}

	.wishes h2 {
		font-size: 1.05rem;
	}

	.wishes h2 + :global(*) {
		margin-top: -0.5rem;
	}

	.wishes .hint {
		margin: 0;
		font-size: 0.9rem;
		color: var(--color-muted);
	}

	.date-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-top: -0.75rem;
	}

	.date-actions button {
		min-height: 2.75rem;
	}

	/* "kr", "%" and "km" fit beside the figure at every width. */
	.short-unit input.has-unit,
	.short-unit input.has-unit[aria-invalid='true'] {
		padding-right: 2.75rem;
	}

	.unit-input.short-unit .unit {
		position: absolute;
		transform: translateY(-50%);
	}

	/* Except with large text on a small phone: there the unit goes under the figure. */
	@container unit-input (max-width: 7rem) {
		.short-unit input.has-unit,
		.short-unit input.has-unit[aria-invalid='true'] {
			padding-right: 0.65rem;
		}

		.unit-input.short-unit .unit {
			position: static;
			transform: none;
		}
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
