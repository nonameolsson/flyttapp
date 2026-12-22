<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { resolve } from '$app/paths';
	import { costSettings, rentLimit } from '#lib/costs.ts';
	import {
		EMPLOYMENT_TYPES,
		FINANCE_LIMITS,
		financeGaps,
		type FinanceField,
		type FinanceGap,
		type FinanceProblem
	} from '#lib/finance/finance.ts';
	import { employmentLabel, formatWhole } from '#lib/finance/summary.ts';
	import '#lib/finance/finance.css';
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
	let ready = $derived(data.members.filter((p) => gaps.get(p.id)?.length === 0));
	let anyIncome = $derived(data.finances.some((row) => row.monthly_income != null));
	let income = $derived(data.finances.reduce((sum, row) => sum + (row.monthly_income ?? 0), 0));
	let savings = $derived(data.finances.reduce((sum, row) => sum + (row.savings ?? 0), 0));
	let anySavings = $derived(data.finances.some((row) => row.savings != null));
	let multiple = $derived(costSettings(data.household).incomeMultiple);
	let limit = $derived(
		rentLimit(
			data.finances.map((row) => row.monthly_income),
			multiple
		)
	);

	const gapLabel: Record<FinanceGap, () => string> = {
		employment: m.finances_gap_employment,
		income: m.finances_gap_income,
		savings: m.finances_gap_savings
	};
	const listFormat = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', {
		type: 'conjunction'
	});

	/** "Missing employment and savings", for the member's line on the tag. */
	function missingText(list: FinanceGap[]): string {
		return m.finances_missing({ list: listFormat.format(list.map((gap) => gapLabel[gap]())) });
	}

	/** "Permanent since 2019": the member's employment in a few words, or null. */
	function employmentText(row: FinanceProfileRow | undefined): string | null {
		if (!row?.employment_type) return null;
		const label = employmentLabel(row.employment_type, locale);
		const year = row.employment_start?.slice(0, 4);
		return year ? `${label} ${m.finances_member_since({ year })}` : label;
	}

	// On a phone one member's sheet shows at a time, picked with a switch; the
	// tag above already sums up both. Without JavaScript every sheet shows.
	let switching = $state(false);
	onMount(() => (switching = true));
	let picked = $state<string | null>(null);
	let shown = $derived(picked ?? data.profile.id);

	function linksText(count: number): string {
		if (count === 0) return m.finances_links_none();
		if (count === 1) return m.finances_links_one();
		return m.finances_links_many({ count });
	}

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
	<title>{m.finances_nav_incomes()} · {m.finances_title()} · {m.app_name()}</title>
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

<!-- The finances in three parts: the tag (the household at a glance, and the
     way to a summary), each member's sheet, and what landlords see. On a wide
     screen the landlord part stands in its own column beside the members. -->
<div class="finance-page">
	<header class="head">
		<h1>{m.finances_title()}</h1>
		<p class="lede">{m.finances_lede()}</p>
	</header>

	<ReadyToApply
		members={data.members}
		finances={data.finances}
		checks={data.checks}
		{gaps}
		{missingText}
		{nameOf}
	/>

	<!-- The household at a glance: totals, the rent they reach, and who still has gaps. -->
	<section class="coupon ticket finance-tag" aria-labelledby="finance-tag-title">
		<div class="stub">
			<span class="stub-label">{m.finances_ticket_stub()}</span>
			<span class="stub-score">{ready.length}/{data.members.length}</span>
		</div>
		<div class="coupon-body">
			<h2 id="finance-tag-title" class="ticket-title">{m.finances_ticket_title()}</h2>
			<p class="coupon-meta">
				{data.members.length === 1
					? m.finances_ticket_meta_one({ times: formatWhole(multiple, locale) })
					: m.finances_ticket_meta({
							count: data.members.length,
							times: formatWhole(multiple, locale)
						})}
			</p>
			<dl class="finance-facts">
				<div class:missing={!anyIncome}>
					<dt class="box-label">{m.finances_fact_income()}</dt>
					<dd>{anyIncome ? `${formatWhole(income, locale)} kr` : '–'}</dd>
				</div>
				<div class:missing={limit === null}>
					<dt class="box-label">{m.finances_fact_rent_limit()}</dt>
					<dd>{limit === null ? '–' : `${formatWhole(limit, locale)} kr`}</dd>
				</div>
				<div class:missing={!anySavings}>
					<dt class="box-label">{m.finances_fact_savings()}</dt>
					<dd>{anySavings ? `${formatWhole(savings, locale)} kr` : '–'}</dd>
				</div>
			</dl>
			<ul class="roster">
				{#each data.members as member (member.id)}
					{@const stored = byMember.get(member.id)}
					{@const missing = gaps.get(member.id) ?? []}
					{@const employment = employmentText(stored)}
					<li>
						<a
							href="#member-{member.id}"
							class="roster-name"
							class:email={!member.display_name}
							onclick={() => (picked = member.id)}
						>
							{nameOf(member)}
						</a>
						<span class="roster-income">
							{#if stored?.monthly_income != null}
								<span class="fact-value">{formatWhole(stored.monthly_income, locale)}</span>
								<span class="muted small">{m.unit_sek_month()}</span>
							{/if}
						</span>
						<span class="roster-state">
							{#if missing.length > 0}
								<span class="badge muted">{missingText(missing)}</span>
							{:else if employment}
								<span class="muted small">{employment}</span>
							{/if}
						</span>
					</li>
				{/each}
			</ul>
			<p class="ticket-action">
				<a class="button" href={resolve('/(app)/finances/summary')}>{m.finances_make_summary()}</a>
			</p>
		</div>
	</section>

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
					{@const missing = gaps.get(member.id)?.length ?? 0}
					<button
						type="button"
						aria-pressed={shown === member.id}
						aria-controls="member-{member.id}"
						class:email={!member.display_name}
						onclick={() => (picked = member.id)}
					>
						<span class="switch-name">{nameOf(member)}</span>
						{#if missing > 0}
							<span class="switch-gap">{m.finances_switch_missing({ count: missing })}</span>
						{/if}
					</button>
				{/each}
			</div>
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
							stored
						)}
						{@render money(member.id, 'savings', m.finances_savings(), 'kr', stored, true)}
					</div>
					<p class="muted small money-hint" id="h-savings-{member.id}">
						{m.finances_savings_hint()}
					</p>
				</fieldset>

				<details
					class="part finance-more"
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

	<section class="group landlord" aria-labelledby="landlord-title">
		<h2 id="landlord-title">{m.finances_group_landlord()}</h2>
		<div class="sheet">
			<form
				class="part"
				method="POST"
				action="?/intro"
				use:enhance={introSave.submit}
				{@attach introSave.form}
			>
				<h3 id="intro-title">{m.finances_intro_title()}</h3>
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
			<div class="part links-part">
				<div class="part-head">
					<h3>{m.summary_links_title()}</h3>
					<span class="links-count">{linksText(data.activeLinks)}</span>
				</div>
				<p class="muted small">{m.finances_links_hint()}</p>
				<p class="links-manage">
					<a href="{resolve('/(app)/finances/summary')}#links">{m.finances_links_manage()}</a>
				</p>
			</div>
		</div>
	</section>
</div>
