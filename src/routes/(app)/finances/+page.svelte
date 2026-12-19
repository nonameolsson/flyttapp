<script lang="ts">
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { resolve } from '$app/paths';
	import {
		EMPLOYMENT_TYPES,
		FINANCE_LIMITS,
		type FinanceField,
		type FinanceProblem
	} from '#lib/finance/finance.ts';
	import { employmentLabel, formatWhole } from '#lib/finance/summary.ts';
	import '#lib/finance/finance.css';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { FinanceProfileRow } from '#lib/supabase/database.types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const locale = getLocale();

	let byMember = $derived(new Map(data.finances.map((row) => [row.user_id, row])));
	let filled = $derived(data.members.filter((p) => byMember.get(p.id)?.monthly_income != null));
	let income = $derived(data.finances.reduce((sum, row) => sum + (row.monthly_income ?? 0), 0));
	let savings = $derived(data.finances.reduce((sum, row) => sum + (row.savings ?? 0), 0));
	let anySavings = $derived(data.finances.some((row) => row.savings != null));

	// Each member's card and the introduction save as a field is set or left.
	// Not reactive on purpose: each Autosave holds its own state, and the map only finds it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const saves = new Map<string, Autosave>();
	function saveFor(key: string): Autosave {
		let save = saves.get(key);
		if (!save) saves.set(key, (save = new Autosave()));
		return save;
	}
	const introSave = saveFor('intro');

	/** One member's latest answer: from this visit's saves, or a post without JavaScript. */
	function answerFor(memberId: string): Record<string, unknown> | null {
		const answer = saveFor(memberId).answer;
		if (answer !== undefined) return answer;
		return form && 'member' in form && form.member === memberId ? form : null;
	}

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

	let introAnswer = $derived(introSave.answer === undefined ? form : introSave.answer);
	let introProblem = $derived(
		introAnswer && 'introProblem' in introAnswer
			? (introAnswer.introProblem as 'personnummer' | 'too_long' | 'failed')
			: null
	);
</script>

<svelte:head>
	<title>{m.finances_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet text(
	memberId: string,
	name: FinanceField,
	label: string,
	stored: FinanceProfileRow | undefined,
	options: {
		max?: number;
		hint?: string;
		multiline?: boolean;
		autocomplete?: 'organization' | 'organization-title' | 'off';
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
		{#if options.multiline}
			<textarea
				{id}
				{name}
				rows="2"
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
	hint?: string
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
					hint ? `h-${name}-${memberId}` : null,
					problem ? `e-${name}-${memberId}` : null
				]
					.filter(Boolean)
					.join(' ') || undefined}
			/>
			<span class="unit" aria-hidden="true">{unit}</span>
		</span>
		{#if hint}<p class="muted small" id="h-{name}-{memberId}">{hint}</p>{/if}
		{#if problem}<p class="field-error" id="e-{name}-{memberId}">{errorText(name, problem)}</p>{/if}
	</div>
{/snippet}

<h1>{m.finances_title()}</h1>
<p class="lede">{m.finances_lede()}</p>

<!-- The ticket: the household's totals, and the way to a landlord summary. -->
<section class="coupon ticket finance-ticket" aria-labelledby="finance-ticket-title">
	<div class="stub">
		<span class="stub-label">{m.finances_ticket_stub()}</span>
		<span class="stub-score">{filled.length}/{data.members.length}</span>
	</div>
	<div class="coupon-body">
		<h2 id="finance-ticket-title" class="ticket-title">{m.finances_ticket_title()}</h2>
		<p class="coupon-meta">
			{data.members.length === 1
				? m.finances_ticket_meta_one()
				: m.finances_ticket_meta({ count: data.members.length })}
		</p>
		<div class="ticket-facts">
			<a href="#member-{data.members[0]?.id}">
				<span class="box-label">{m.finances_fact_income()}</span>
				{#if filled.length > 0}
					<span class="fact-value">{formatWhole(income, locale)} kr</span>
				{:else}
					<span class="badge muted">–</span>
				{/if}
			</a>
			<a href="#member-{data.members[0]?.id}">
				<span class="box-label">{m.finances_fact_savings()}</span>
				{#if anySavings}
					<span class="fact-value">{formatWhole(savings, locale)} kr</span>
				{:else}
					<span class="badge muted">–</span>
				{/if}
			</a>
			<a href={resolve('/(app)/finances/summary')}>
				<span class="box-label">{m.finances_fact_links()}</span>
				<span class="fact-value">{data.activeLinks}</span>
			</a>
		</div>
		<p class="ticket-action">
			<a class="button" href={resolve('/(app)/finances/summary')}>{m.finances_make_summary()}</a>
		</p>
	</div>
</section>

<p class="muted small never-note">{m.finances_never()}</p>

{#each data.members as member (member.id)}
	{@const stored = byMember.get(member.id)}
	{@const isYou = member.id === data.profile.id}
	{@const save = saveFor(member.id)}
	{@const hasErrors = Boolean(answerFor(member.id)?.errors)}
	<section
		class="card finance-member"
		id="member-{member.id}"
		aria-labelledby="member-title-{member.id}"
	>
		<div class="finance-member-head">
			<h2 id="member-title-{member.id}" class:email={!member.display_name}>{nameOf(member)}</h2>
			{#if isYou}<span class="stamp status">{m.finances_member_you()}</span>{/if}
		</div>
		<form method="POST" action="?/save" novalidate use:enhance={save.submit} {@attach save.form}>
			<input type="hidden" name="member" value={member.id} />

			<fieldset class="plain">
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

			<hr class="perforation" />

			<fieldset class="plain">
				<legend>{m.finances_money()}</legend>
				<div class="pair wide">
					{@render money(
						member.id,
						'monthly_income',
						m.finances_income(),
						m.unit_sek_month(),
						stored
					)}
					{@render money(
						member.id,
						'savings',
						m.finances_savings(),
						'kr',
						stored,
						m.finances_savings_hint()
					)}
				</div>
			</fieldset>

			<details
				class="finance-more"
				open={Boolean(
					stored?.current_housing ||
					stored?.reference_info ||
					stored?.pets ||
					stored?.smoking != null ||
					hasErrors
				) || undefined}
			>
				<summary>
					{isYou ? m.finances_more() : m.finances_more_named({ name: nameOf(member) })}
				</summary>
				<div class="finance-more-body">
					{@render text(member.id, 'current_housing', m.finances_current_housing(), stored, {
						max: FINANCE_LIMITS.current_housing,
						multiline: true
					})}
					{@render text(member.id, 'reference_info', m.finances_references(), stored, {
						max: FINANCE_LIMITS.reference_info,
						multiline: true,
						hint: m.finances_references_hint()
					})}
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

			<div class="save-row">
				<SaveState {save} idle={updatedText(stored) ?? m.autosave_idle()} />
				<noscript>
					<button type="submit">
						{data.members.length > 1 && member.display_name
							? m.finances_save_named({ name: member.display_name })
							: m.finances_save()}
					</button>
				</noscript>
			</div>
		</form>
	</section>
{/each}

<section class="card" aria-labelledby="intro-title">
	<h2 id="intro-title">{m.finances_intro_title()}</h2>
	<form method="POST" action="?/intro" use:enhance={introSave.submit} {@attach introSave.form}>
		<div class="field">
			<label for="f-summary_intro">{m.finances_intro_label()}</label>
			<textarea
				id="f-summary_intro"
				name="summary_intro"
				rows="4"
				maxlength={FINANCE_LIMITS.summary_intro}
				aria-describedby="intro-hint{introProblem ? ' intro-error' : ''}"
				aria-invalid={introProblem && introProblem !== 'failed' ? true : undefined}
				defaultValue={form && 'introValue' in form
					? form.introValue
					: (data.household.summary_intro ?? '')}></textarea>
			<p class="muted small" id="intro-hint">{m.finances_intro_hint()}</p>
			{#if introProblem && introProblem !== 'failed'}
				<p class="field-error" id="intro-error">
					{introProblem === 'personnummer'
						? m.finances_error_personnummer()
						: introProblem === 'too_long'
							? m.finances_error_too_long()
							: m.error_generic()}
				</p>
			{/if}
		</div>
		<div class="save-row">
			<SaveState save={introSave} invalid={m.autosave_invalid()} />
			<noscript>
				<button type="submit" class="secondary">{m.finances_intro_save()}</button>
			</noscript>
		</div>
	</form>
</section>
