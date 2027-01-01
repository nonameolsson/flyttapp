<script lang="ts">
	import { enhance } from '$app/forms';
	import { Autosave } from '#lib/autosave/autosave.svelte.ts';
	import SaveState from '#lib/autosave/SaveState.svelte';
	import { gapField, type FinanceGap } from '#lib/finance/finance.ts';
	import { keptOpen } from '#lib/kept-open.ts';
	import {
		applicationReadiness,
		CHECK_NOTE_MAX,
		STALE_MONTHS,
		type ReadinessItem
	} from '#lib/finance/readiness.ts';
	import { applicationItemLabel, formatLongDate } from '#lib/finance/summary.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type {
		ApplicationCheckRow,
		ApplicationItem,
		FinanceProfileRow
	} from '#lib/supabase/database.types.ts';

	/**
	 * "Redo att söka" (spec 7.5): which documents each member has ready for a
	 * landlord, and what the finance profile still lacks. Only whether a
	 * document is ready is kept, never the document. Each row saves on its own.
	 */
	let {
		members,
		finances,
		checks,
		gaps,
		missingText,
		nameOf,
		onpick,
		showGaps
	}: {
		members: { id: string; display_name: string | null; email: string }[];
		finances: FinanceProfileRow[];
		checks: ApplicationCheckRow[];
		gaps: Map<string, FinanceGap[]>;
		missingText: (list: FinanceGap[]) => string;
		nameOf: (member: { display_name: string | null; email: string }) => string;
		/** A link leads to this member's sheet, which must show before the page can scroll to it. */
		onpick: (memberId: string) => void;
		/** False when the member switch below already says what each profile lacks. */
		showGaps: boolean;
	} = $props();

	const locale = getLocale();
	const stayOpen = keptOpen();
	/** The rows as the member left them, or a save would fold them and take the keyboard's place. */
	const opened = $state<Record<string, boolean>>({});

	/** Today in Sweden, as the stale check compares dates. */
	const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });

	let readiness = $derived(
		applicationReadiness(
			members.map((member) => member.id),
			finances,
			checks,
			today
		)
	);

	const hint: Record<ApplicationItem, () => string> = {
		id: m.application_hint_id,
		employment_certificate: m.application_hint_employment_certificate,
		income_proof: m.application_hint_income_proof,
		references: m.application_hint_references,
		credit_check: m.application_hint_credit_check,
		// Part of the housing reference now; never listed.
		previous_landlord: m.application_hint_references
	};

	// Not reactive on purpose: each Autosave holds its own state, and the map only finds it.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const saves = new Map<string, Autosave>();
	function saveFor(key: string): Autosave {
		let save = saves.get(key);
		if (!save) saves.set(key, (save = new Autosave({ slip: true })));
		return save;
	}

	/** Where to get an item; the proof of income depends on where the income comes from. */
	function hintText(memberId: string, item: ApplicationItem): string {
		if (item !== 'income_proof') return hint[item]();
		switch (finances.find((row) => row.user_id === memberId)?.employment_type) {
			case 'retired':
				return m.application_hint_income_proof_retired();
			case 'student':
				return m.application_hint_income_proof_student();
			case 'self_employed':
				return m.application_hint_income_proof_self_employed();
			case 'other':
				return m.application_hint_income_proof_other();
			default:
				return hint[item]();
		}
	}

	function problemText(save: Autosave): string | null {
		const answer = save.answer;
		if (!answer || !('checkProblem' in answer)) return null;
		switch (answer.checkProblem) {
			case 'personnummer':
				return m.finances_error_personnummer();
			case 'too_long':
				return m.finances_error_too_long();
			case 'date':
				return m.finances_error_date();
			default:
				return m.error_generic();
		}
	}

	/** Ready, but the app cannot tell when it gets too old. */
	const isUndated = ({ item, state, check }: ReadinessItem) =>
		state === 'ready' && STALE_MONTHS[item] !== undefined && !check?.ready_on;

	function stateText(entry: ReadinessItem): string | null {
		if (entry.state === 'stale') {
			return entry.item === 'employment_certificate'
				? m.application_state_stale_month()
				: m.application_state_stale();
		}
		if (entry.atContract) return m.application_state_at_contract();
		if (entry.state === 'not_needed') return m.application_state_not_needed();
		if (entry.derived) return m.application_state_from_profile();
		if (isUndated(entry)) return m.application_state_undated();
		return null;
	}
</script>

{#snippet row(memberId: string, entry: ReadinessItem)}
	<!-- The member last: a link to a field here, as from a home's page, shows their sheet. -->
	{@const key = `${entry.item}-${memberId}`}
	{@const save = saveFor(key)}
	{@const problem = problemText(save)}
	{@const state = stateText(entry)}
	<!-- Only where they say something, or where one was written before. -->
	{@const dated = STALE_MONTHS[entry.item] !== undefined || Boolean(entry.check?.ready_on)}
	{@const noting = (!entry.optional && !entry.atContract) || Boolean(entry.check?.note)}
	{@const owner = nameOf(members.find((p) => p.id === memberId)!)}
	{@const readyOn = entry.check?.ready_on
		? formatLongDate(`${entry.check.ready_on}T12:00:00Z`, locale)
		: null}
	{@const noted = [readyOn, entry.check?.note].filter(Boolean).join(' · ')}
	<li class="check-row" data-state={entry.state}>
		<form
			method="POST"
			action="?/check"
			use:enhance={save.submit}
			{@attach save.form}
			aria-label="{applicationItemLabel(entry.item, locale)}, {owner}"
		>
			<input type="hidden" name="member" value={memberId} />
			<input type="hidden" name="item" value={entry.item} />
			<div class="check-main">
				<label class="checkbox">
					<input
						id="check-{key}"
						type="checkbox"
						name="ready"
						checked={entry.check?.ready || entry.derived}
						disabled={entry.derived && !entry.check?.ready}
						aria-describedby="hint-{key}"
						onchange={({ currentTarget }) => {
							// Its date is what says when it gets too old, and is asked for here.
							const undated = STALE_MONTHS[entry.item] !== undefined && !entry.check?.ready_on;
							if (currentTarget.checked && undated) opened[key] = true;
						}}
					/>
					<span class="check-name">{applicationItemLabel(entry.item, locale)}</span>
				</label>
				{#if state}
					<span class={entry.state === 'stale' ? 'badge warn' : 'badge muted'}>{state}</span>
				{/if}
				<SaveState {save} idle="" />
			</div>
			{#if noted}<p class="muted small check-noted">{noted}</p>{/if}
			<!-- Where to get it, and its date and note: one tap away, so the list stays short. -->
			<details
				class="check-more"
				bind:open={() => Boolean(problem) || (opened[key] ?? false), (open) => (opened[key] = open)}
			>
				<summary class="small">
					{m.application_row_more()}<span class="visually-hidden">
						: {applicationItemLabel(entry.item, locale)}, {owner}
					</span>
				</summary>
				<p class="muted small check-hint" id="hint-{key}">{hintText(memberId, entry.item)}</p>
				{#if STALE_MONTHS[entry.item] !== undefined}
					<p class="muted small" id="why-{key}">{m.application_date_why()}</p>
				{/if}
				{#if dated || noting}
					<div class="pair">
						{#if dated}
							<div class="field">
								<label for="d-{key}">{m.application_ready_on()}</label>
								<input
									id="d-{key}"
									name="ready_on"
									type="date"
									class="figure"
									aria-describedby={STALE_MONTHS[entry.item] !== undefined
										? `why-${key}`
										: undefined}
									defaultValue={entry.check?.ready_on ?? ''}
								/>
							</div>
						{/if}
						{#if noting}
							<div class="field">
								<label for="n-{key}">{m.application_note()}</label>
								<input
									id="n-{key}"
									name="note"
									maxlength={CHECK_NOTE_MAX}
									autocomplete="off"
									placeholder={dated ? m.application_note_placeholder() : undefined}
									defaultValue={entry.check?.note ?? ''}
									aria-invalid={problem ? true : undefined}
								/>
							</div>
						{/if}
					</div>
				{/if}
				{#if problem}<p class="field-error" role="alert">{problem}</p>{/if}
			</details>
			<noscript>
				<button type="submit" class="secondary small">{m.finances_save()}</button>
			</noscript>
		</form>
	</li>
{/snippet}

<section class="ready-to-apply sheet" aria-labelledby="ready-title">
	<div class="part ready-head">
		<div class="part-head">
			<h2 id="ready-title">{m.application_title()}</h2>
			<span class={readiness.done === readiness.total ? 'stamp good' : 'stamp status'}>
				{m.application_count({ done: readiness.done, total: readiness.total })}
			</span>
		</div>
		<p class="muted small">{m.application_lede()}</p>
	</div>
	<div class="ready-members">
		{#each readiness.members as member (member.userId)}
			{@const person = members.find((p) => p.id === member.userId)!}
			{@const missing = gaps.get(member.userId) ?? []}
			<!-- What this member does not need stands with what nobody has to have. -->
			{@const aside = member.items.filter(
				(entry) => entry.optional || entry.state === 'not_needed'
			)}
			<div class="part ready-member">
				<div class="part-head">
					<h3 class:email={!person.display_name}>{nameOf(person)}</h3>
					{#if readiness.members.length > 1}
						<span class="small ready-count">
							{m.application_count({ done: member.done, total: member.total })}
						</span>
					{/if}
				</div>
				{#if showGaps && missing.length > 0}
					<p class="small ready-gaps">
						<a
							href="#f-{gapField(
								missing[0],
								finances.find((row) => row.user_id === member.userId)
							)}-{member.userId}"
							onclick={() => onpick(member.userId)}
						>
							{m.application_profile_gaps()}
						</a>
						<span class="muted">{missingText(missing)}</span>
					</p>
				{/if}
				<ul class="check-list">
					{#each member.items.filter((entry) => !aside.includes(entry)) as entry (entry.item)}
						{@render row(member.userId, entry)}
					{/each}
				</ul>
				<details
					class="ready-optional"
					bind:open={
						() =>
							opened[member.userId] ??
							stayOpen(
								member.userId,
								aside.some((entry) => entry.optional && entry.check)
							) ??
							false,
						(open) => (opened[member.userId] = open)
					}
				>
					<summary class="small">{m.application_optional()}</summary>
					<ul class="check-list">
						{#each aside as entry (entry.item)}
							{@render row(member.userId, entry)}
						{/each}
					</ul>
				</details>
			</div>
		{/each}
	</div>
	<p class="part muted small ready-never">{m.application_never()}</p>
</section>
