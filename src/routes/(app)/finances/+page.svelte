<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { resolve } from '$app/paths';
	import { combinedIncome } from '#lib/costs.ts';
	import {
		EMPLOYMENT_TYPES,
		FINANCE_LIMITS,
		FORM_FIELDS,
		financeGaps,
		housingReference,
		type FinanceField,
		type FinanceGap,
		type FinanceProblem
	} from '#lib/finance/finance.ts';
	import { employmentLabel, formatSek, formatWhole } from '#lib/finance/summary.ts';
	import '#lib/finance/finance.css';
	import { keptOpen } from '#lib/kept-open.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { FinanceProfileRow } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';
	import ReadyToApply from './ReadyToApply.svelte';

	let { data, form }: PageProps = $props();

	const locale = getLocale();

	let byMember = $derived(new Map(data.finances.map((row) => [row.user_id, row])));
	let gaps = $derived(new Map(data.members.map((p) => [p.id, financeGaps(byMember.get(p.id))])));
	let income = $derived(combinedIncome(data.finances.map((row) => row.monthly_income)));
	/** Someone's income is not in the sum. */
	let incomePartial = $derived(
		data.members.some((p) => (byMember.get(p.id)?.monthly_income ?? null) === null)
	);
	let adults = $derived(data.household.adults ?? data.members.length);

	const gapLabel: Record<FinanceGap, () => string> = {
		employment: m.finances_gap_employment,
		income: m.finances_gap_income
	};
	const listFormat = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
		type: 'conjunction'
	});

	/** "Missing employment and savings", for the member's line on the tag. */
	function missingText(list: FinanceGap[]): string {
		return m.finances_missing({ list: listFormat.format(list.map((gap) => gapLabel[gap]())) });
	}

	// One member's sheet shows at a time, picked with a switch or by a link to it.
	// Without JavaScript every sheet shows.
	let switching = $state(false);
	let picked = $state<string | null>(null);
	let shown = $derived(picked ?? data.profile.id);
	onMount(() => (switching = true));

	/** A link to a member's sheet, or to a field in it, shows that member first. */
	async function toLinked() {
		const target = document.getElementById(location.hash.slice(1));
		const member = data.members.find((p) => target?.id.endsWith(p.id));
		if (!target || !member) return;
		picked = member.id;
		await tick();
		// The optional facts are folded; after the tick, or the page's own update folds them again.
		// At its full height at once, so that the field can take the keyboard and the scroll lands right.
		const folded = target.closest('details');
		if (folded && !folded.open) {
			folded.dataset.instant = '';
			folded.open = true;
		}
		const field = target.matches('input, select, textarea');
		target.scrollIntoView({ block: field ? 'center' : 'start' });
		if (field) target.focus({ preventScroll: true });
	}
	afterNavigate(() => void toLinked());

	// Each member's card and the household's forms save as a field is set or left.
	// Not reactive on purpose: each Autosave holds its own state, and the map only finds it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const saves = new Map<string, Autosave>();
	function saveFor(key: string): Autosave {
		let save = saves.get(key);
		if (!save) saves.set(key, (save = new Autosave({ slip: true })));
		return save;
	}
	const sizeSave = saveFor('size');
	const guarantorSave = saveFor('guarantor');

	/** A change on this member's sheet was refused or did not reach the server. */
	function notSaved(memberId: string): boolean {
		const { status } = saveFor(memberId);
		return status === 'invalid' || status === 'failed';
	}

	/** One member's latest answer: from this visit's saves, or a post without JavaScript. */
	function answerFor(memberId: string): Record<string, unknown> | null {
		const answer = saveFor(memberId).answer;
		if (answer !== undefined) return answer;
		return form && 'member' in form && form.member === memberId ? form : null;
	}

	const stayOpen = keptOpen();

	function nameOf(member: { display_name: string | null; email: string }): string {
		return member.display_name || member.email;
	}

	/** The value the user typed if a post without JavaScript failed, otherwise the stored value. */
	function value(
		memberId: string,
		name: FinanceField,
		stored: FinanceProfileRow | undefined
	): string {
		// Only a post without JavaScript: with autosave the field already holds what was
		// typed, and a late answer would overwrite an edit made since.
		if (form && 'member' in form && form.member === memberId && 'values' in form) {
			return form.values?.[name] ?? '';
		}
		// Current housing was a field of its own; its text is part of the reference.
		if (name === 'reference_info') {
			return housingReference(stored?.current_housing, stored?.reference_info);
		}
		const raw = stored?.[name];
		if (raw === null || raw === undefined) return '';
		if (name === 'smoking') return raw ? 'yes' : 'no';
		if (typeof raw === 'number') return formatWhole(raw, locale);
		return String(raw);
	}

	function problemOf(memberId: string, name: FinanceField): FinanceProblem | undefined {
		const answer = answerFor(memberId);
		return answer && 'errors' in answer
			? (answer.errors as Partial<Record<FinanceField, FinanceProblem>> | undefined)?.[name]
			: undefined;
	}

	function errorText(name: FinanceField, problem: FinanceProblem): string {
		if (problem === 'personnummer') return m.finances_error_personnummer();
		if (problem === 'too_long') return m.finances_error_too_long();
		if (name === 'employment_start') return m.finances_error_date();
		if (name === 'employment_type') return m.finances_error_type();
		return m.finances_error_amount();
	}

	function updatedText(row: FinanceProfileRow | undefined): string | null {
		if (!row) return null;
		const date = new Date(row.updated_at).toLocaleDateString(locale === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'short'
		});
		return m.finances_updated({ date });
	}

	/** A household form's latest answer: from this visit's saves, or a post without JavaScript. */
	let sizeAnswer = $derived(sizeSave.answer === undefined ? form : sizeSave.answer);
	let sizeError = $derived(
		sizeAnswer && 'sizeError' in sizeAnswer ? (sizeAnswer.sizeError as string) : null
	);
	/** Whether the household's saved standard lets landlords see the guarantor. */
	let guarantorIncluded = $derived(data.household.summary_fields?.includes('guarantor') ?? false);
	/** Links already made keep their own choice, so the standard alone does not say who sees it. */
	let guarantorText = $derived.by(() => {
		const { showing, without } = data.guarantorLinks;
		const links = guarantorIncluded
			? without === 1
				? m.guarantor_links_without_one()
				: without > 1 && m.guarantor_links_without({ count: without })
			: showing === 1
				? m.guarantor_links_showing_one()
				: showing > 1 && m.guarantor_links_showing({ count: showing });
		return [guarantorIncluded ? m.guarantor_shown() : m.guarantor_hidden(), links]
			.filter(Boolean)
			.join(' ');
	});
	let sizeWrong = $derived<string[]>(
		sizeAnswer && 'sizeWrong' in sizeAnswer ? (sizeAnswer.sizeWrong as string[]) : []
	);
</script>

<svelte:window onhashchange={() => void toLinked()} />

<svelte:head>
	<title>{m.finances_nav_about()} · {m.nav_us()} · {m.app_name()}</title>
</svelte:head>

{#snippet text(
	memberId: string,
	name: FinanceField,
	label: string,
	stored: FinanceProfileRow | undefined,
	options: {
		max?: number;
		hint?: string;
		/** A textarea of this many rows. */
		rows?: number;
		autocomplete?: AutoFill | 'organization-title';
	} = {}
)}
	{@const problem = problemOf(memberId, name)}
	{@const id = `f-${name}-${memberId}`}
	{@const describedBy =
		[options.hint ? `h-${name}-${memberId}` : null, problem ? `e-${name}-${memberId}` : null]
			.filter(Boolean)
			.join(' ') || undefined}
	<div class="field">
		<label for={id}>{label}</label>
		{#if options.rows}
			<textarea
				{id}
				{name}
				rows={options.rows}
				maxlength={options.max}
				aria-invalid={problem ? true : undefined}
				aria-describedby={describedBy}
				defaultValue={value(memberId, name, stored)}></textarea>
		{:else}
			<input
				{id}
				{name}
				defaultValue={value(memberId, name, stored)}
				maxlength={options.max}
				autocomplete={options.autocomplete ?? 'off'}
				aria-invalid={problem ? true : undefined}
				aria-describedby={describedBy}
			/>
		{/if}
		{#if options.hint}<p class="muted small" id="h-{name}-{memberId}">{options.hint}</p>{/if}
		{#if problem}<p class="field-error" id="e-{name}-{memberId}">{errorText(name, problem)}</p>{/if}
	</div>
{/snippet}

{#snippet money(
	memberId: string,
	name: 'monthly_income' | 'savings',
	label: string,
	unit: string,
	stored: FinanceProfileRow | undefined,
	hintBelow?: boolean
)}
	{@const problem = problemOf(memberId, name)}
	{@const id = `f-${name}-${memberId}`}
	<div class="field">
		<label for={id}>{label}<span class="visually-hidden"> ({unit})</span></label>
		<span class="unit-input">
			<input
				{id}
				{name}
				inputmode="numeric"
				autocomplete="off"
				class="figure has-unit"
				defaultValue={value(memberId, name, stored)}
				aria-invalid={problem ? true : undefined}
				aria-describedby={[
					hintBelow ? `h-${name}-${memberId}` : null,
					problem ? `e-${name}-${memberId}` : null
				]
					.filter(Boolean)
					.join(' ') || undefined}
			/>
			<span class="unit" aria-hidden="true">{unit}</span>
		</span>
		{#if problem}<p class="field-error" id="e-{name}-{memberId}">{errorText(name, problem)}</p>{/if}
	</div>
{/snippet}

<!-- Who the household is: what a landlord asks for (the checklist), each
     member's work, income and housing reference, and the household as a whole. -->
<div class="finance-page">
	<header class="head">
		<h1>{m.finances_nav_about()}</h1>
		<p class="lede">{m.finances_lede()}</p>
	</header>

	<ReadyToApply
		members={data.members}
		finances={data.finances}
		checks={data.checks}
		{gaps}
		{missingText}
		{nameOf}
		onpick={(memberId: string) => (picked = memberId)}
		showGaps={data.members.length < 2}
	/>

	<section class="group members" aria-labelledby="members-title">
		<h2 id="members-title">{m.finances_group_members()}</h2>
		<p class="muted small never-note">{m.finances_never()}</p>
		{#if switching && data.members.length > 1}
			<div
				class="member-switch"
				role="group"
				aria-label={m.finances_group_members()}
				{@attach travellingMark}
			>
				{#each data.members as member (member.id)}
					{@const missing = gaps.get(member.id) ?? []}
					<button
						type="button"
						aria-pressed={shown === member.id}
						aria-controls="member-{member.id}"
						class:email={!member.display_name}
						onclick={() => (picked = member.id)}
					>
						<span class="switch-name">{nameOf(member)}</span>
						{#if notSaved(member.id)}
							<span class="switch-gap unsaved">{m.finances_switch_unsaved()}</span>
						{:else if missing.length > 0}
							<span class="switch-gap">{missingText(missing)}</span>
						{/if}
					</button>
				{/each}
			</div>
			<!-- Leaving a field for the other tab saves it, and the sheet that says it failed is then hidden. -->
			<p class="visually-hidden" role="status">
				{#each data.members as member (member.id)}
					{#if shown !== member.id && notSaved(member.id)}
						{nameOf(member)}: {m.finances_switch_unsaved()}
					{/if}
				{/each}
			</p>
		{/if}

		{#each data.members as member (member.id)}
			{@const stored = byMember.get(member.id)}
			{@const isYou = member.id === data.profile.id}
			{@const save = saveFor(member.id)}
			{@const hasErrors = Boolean(answerFor(member.id)?.errors)}
			<form
				class="sheet finance-member"
				class:away={switching && shown !== member.id}
				id="member-{member.id}"
				aria-labelledby="member-title-{member.id}"
				method="POST"
				action="?/save"
				novalidate
				use:enhance={save.submit}
				{@attach save.form}
			>
				<input type="hidden" name="member" value={member.id} />
				<div class="part member-head">
					<h3 id="member-title-{member.id}" class:email={!member.display_name}>
						{nameOf(member)}
					</h3>
					{#if isYou}<span class="stamp status">{m.finances_member_you()}</span>{/if}
					<SaveState {save} idle={updatedText(stored) ?? m.autosave_idle()} />
				</div>

				<fieldset class="part plain">
					<legend>{m.finances_employment()}</legend>
					<div class="pair wide">
						{@render text(member.id, 'employer', m.finances_employer(), stored, {
							max: FINANCE_LIMITS.employer,
							autocomplete: 'organization'
						})}
						{@render text(member.id, 'position', m.finances_position(), stored, {
							max: FINANCE_LIMITS.position,
							autocomplete: 'organization-title'
						})}
					</div>
					<div class="pair wide">
						<div class="field">
							<label for="f-employment_type-{member.id}">{m.finances_employment_type()}</label>
							<select
								id="f-employment_type-{member.id}"
								name="employment_type"
								defaultValue={value(member.id, 'employment_type', stored)}
								aria-invalid={problemOf(member.id, 'employment_type') ? true : undefined}
							>
								<option value="">{m.finances_employment_choose()}</option>
								{#each EMPLOYMENT_TYPES as type (type)}
									<option value={type}>{employmentLabel(type, locale)}</option>
								{/each}
							</select>
							{#if problemOf(member.id, 'employment_type')}
								<p class="field-error">{m.finances_error_type()}</p>
							{/if}
						</div>
						<div class="field">
							<label for="f-employment_start-{member.id}">{m.finances_employment_start()}</label>
							<input
								id="f-employment_start-{member.id}"
								name="employment_start"
								type="date"
								class="figure"
								defaultValue={value(member.id, 'employment_start', stored)}
								aria-invalid={problemOf(member.id, 'employment_start') ? true : undefined}
							/>
							{#if problemOf(member.id, 'employment_start')}
								<p class="field-error">{m.finances_error_date()}</p>
							{/if}
						</div>
					</div>
				</fieldset>

				<fieldset class="part plain">
					<legend>{m.finances_money()}</legend>
					<div class="pair money-pair">
						{@render money(
							member.id,
							'monthly_income',
							m.finances_income(),
							m.unit_sek_month(),
							stored,
							true
						)}
						{@render money(member.id, 'savings', m.finances_savings(), 'kr', stored)}
					</div>
					<p class="muted small money-hint" id="h-monthly_income-{member.id}">
						{m.finances_income_hint()}
					</p>
				</fieldset>

				<fieldset class="part plain">
					<!-- Named as the folds under it are: a link from a home's page comes straight here. -->
					<legend>
						{isYou
							? m.finances_reference_title()
							: m.finances_reference_title_named({ name: nameOf(member) })}
					</legend>
					{@render text(member.id, 'reference_info', m.finances_reference_label(), stored, {
						max: FINANCE_LIMITS.reference_info,
						rows: 3,
						hint: m.finances_reference_hint()
					})}
				</fieldset>

				<!-- Only for landlords' own forms (spec 7.20); the summary does not show these. -->
				<details
					class="part finance-more"
					open={stayOpen(
						`forms-${member.id}`,
						FORM_FIELDS.some((name) => problemOf(member.id, name))
					)}
				>
					<summary>
						{isYou ? m.finances_forms() : m.finances_forms_named({ name: nameOf(member) })}
					</summary>
					<div class="finance-more-body">
						<p class="muted small">
							{m.finances_forms_hint()}
							<a href={resolve('/(app)/finances/autofill')}>{m.finances_forms_link()}</a>
						</p>
						<div class="pair wide">
							{@render text(member.id, 'first_name', m.finances_first_name(), stored, {
								max: FINANCE_LIMITS.first_name,
								autocomplete: isYou ? 'given-name' : 'off'
							})}
							{@render text(member.id, 'last_name', m.finances_last_name(), stored, {
								max: FINANCE_LIMITS.last_name,
								autocomplete: isYou ? 'family-name' : 'off'
							})}
						</div>
						{@render text(member.id, 'home_address', m.finances_home_address(), stored, {
							max: FINANCE_LIMITS.home_address,
							autocomplete: 'address-line1'
						})}
						<div class="pair">
							{@render text(member.id, 'home_postal_code', m.finances_home_postal_code(), stored, {
								max: FINANCE_LIMITS.home_postal_code,
								autocomplete: 'postal-code'
							})}
							{@render text(member.id, 'home_city', m.finances_home_city(), stored, {
								max: FINANCE_LIMITS.home_city,
								autocomplete: 'address-level2'
							})}
						</div>
						{@render text(member.id, 'current_landlord', m.finances_current_landlord(), stored, {
							max: FINANCE_LIMITS.current_landlord
						})}
						{@render text(member.id, 'landlord_contact', m.finances_landlord_contact(), stored, {
							max: FINANCE_LIMITS.landlord_contact
						})}
						{@render text(member.id, 'employer_contact', m.finances_employer_contact(), stored, {
							max: FINANCE_LIMITS.employer_contact,
							hint: m.finances_contact_hint()
						})}
					</div>
				</details>

				<details
					class="part finance-more"
					open={stayOpen(member.id, Boolean(stored?.pets || stored?.smoking != null || hasErrors))}
				>
					<summary>
						{isYou ? m.finances_more() : m.finances_more_named({ name: nameOf(member) })}
					</summary>
					<div class="finance-more-body">
						<div class="pair wide">
							{@render text(member.id, 'pets', m.finances_pets(), stored, {
								max: FINANCE_LIMITS.pets,
								hint: m.finances_pets_hint()
							})}
							<div class="field">
								<label for="f-smoking-{member.id}">{m.finances_smoking()}</label>
								<select
									id="f-smoking-{member.id}"
									name="smoking"
									defaultValue={value(member.id, 'smoking', stored)}
								>
									<option value="">{m.finances_smoking_unknown()}</option>
									<option value="no">{m.finances_smoking_no()}</option>
									<option value="yes">{m.finances_smoking_yes()}</option>
								</select>
							</div>
						</div>
					</div>
				</details>

				<noscript>
					<div class="part">
						<button type="submit">
							{data.members.length > 1 && member.display_name
								? m.finances_save_named({ name: member.display_name })
								: m.finances_save()}
						</button>
					</div>
				</noscript>
			</form>
		{/each}
	</section>

	<section class="group household" aria-labelledby="household-title">
		<h2 id="household-title">{m.finances_household_title()}</h2>
		<div class="sheet">
			{#if income !== null}
				<div class="part">
					<h3>{m.finances_income_together()}</h3>
					<p class="together">
						<span class="amount">{formatSek(income, locale)}</span>
						{m.finances_combined_income()}
					</p>
					{#if incomePartial}<p class="small">{m.finances_income_partial()}</p>{/if}
				</div>
			{/if}
			<form
				class="part"
				method="POST"
				action="?/size"
				novalidate
				use:enhance={sizeSave.submit}
				{@attach sizeSave.form}
			>
				<h3>{m.household_size_title()}</h3>
				<p class="muted small">{m.household_size_intro()}</p>
				<div class="pair">
					{#each [['adults', m.household_size_adults(), adults], ['children', m.household_size_children(), data.household.children]] as const as [name, label, count] (name)}
						<div class="field">
							<label for="f-{name}">{label}</label>
							<input
								id="f-{name}"
								{name}
								inputmode="numeric"
								autocomplete="off"
								class="figure"
								defaultValue={String(count)}
								aria-invalid={sizeWrong.includes(name) ? true : undefined}
								aria-describedby={sizeWrong.includes(name) ? 'size-error' : undefined}
							/>
						</div>
					{/each}
				</div>
				{#if sizeError}
					<p class="field-error" role="alert" id="size-error">{sizeError}</p>
				{/if}
				<div class="save-row">
					<SaveState save={sizeSave} />
					<noscript>
						<button type="submit" class="secondary">{m.household_size_save()}</button>
					</noscript>
				</div>
			</form>
			<!-- A yes or no. Who it is, is another person's data: there is no field for it (spec 10). -->
			<form
				class="part"
				method="POST"
				action="?/guarantor"
				use:enhance={guarantorSave.submit}
				{@attach guarantorSave.form}
			>
				<h3>{m.guarantor_title()}</h3>
				<div class="guarantor-row">
					<label class="checkbox">
						<input
							type="checkbox"
							name="has_guarantor"
							defaultChecked={data.household.has_guarantor}
							aria-describedby="guarantor-hint"
						/>
						{m.guarantor_have()}
					</label>
					<SaveState save={guarantorSave} idle="">
						{#snippet more()}
							<!-- Comes with the tick, so it is read out with "Saved"; it is seen under the hint. -->
							{#if guarantorSave.status === 'saved' && data.household.has_guarantor}
								<span class="visually-hidden">{guarantorText}</span>
							{/if}
						{/snippet}
					</SaveState>
					<p class="muted small" id="guarantor-hint">{m.guarantor_hint()}</p>
				</div>
				{#if form && 'guarantorFailed' in form && guarantorSave.answer === undefined}
					<!-- A post without JavaScript; otherwise the line beside the box says it. -->
					<p class="field-error" role="alert">{m.error_generic()}</p>
				{/if}
				{#if data.household.has_guarantor}
					<p class="small guarantor-shown">
						{guarantorText}
						<a class="tap" href="{resolve('/(app)/finances/summary')}#choose-guarantor">
							{guarantorIncluded ? m.guarantor_choose() : m.guarantor_include()}
						</a>
					</p>
				{/if}
				<noscript>
					<button type="submit" class="secondary">{m.finances_save()}</button>
				</noscript>
			</form>
		</div>
	</section>

	<p class="next">
		<a class="button" href={resolve('/(app)/finances/summary')}>{m.finances_make_summary()}</a>
	</p>
</div>

<style>
	.together {
		margin: 0;
	}

	.amount {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
		white-space: nowrap;
	}

	.guarantor-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	/* As large as the checklist's own boxes. */
	.guarantor-row label {
		min-width: 0;
		min-height: 2.75rem;
		hyphens: auto;
		overflow-wrap: anywhere;
		align-items: center;
	}

	.guarantor-row input {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
	}

	.guarantor-row #guarantor-hint {
		flex-basis: 100%;
		order: 1;
	}

	/* Longer than "Saved": under the text, so that it does not push it down. */
	.guarantor-row :global(.save-status.failed) {
		flex-basis: 100%;
		order: 2;
	}

	.guarantor-shown {
		margin-bottom: 0;
	}
</style>
