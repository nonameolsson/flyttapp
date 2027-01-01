<!--
	"Describe it in your own words" (issue #158): a text field that asks the AI
	to fill in the wishes and weights, and the proposal it comes back with.
	Nothing is saved here: `onapply` hands the proposal to the page, which puts
	it in its own form. Hidden without JavaScript (in CSS, so the page does not
	move when it loads), since using the proposal fills fields in place.
-->
<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiButtonLabel from '#lib/ai-work/AiButtonLabel.svelte';
	import AiSlow from '#lib/ai-work/AiSlow.svelte';
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { factorLabel, formatDate, formatNumber, formatRent } from '#lib/listings/labels.ts';
	import type { SearchInput, WeightField, Weights } from '#lib/preferences.ts';
	import type { Factor } from '#lib/scoring.ts';
	import { undoOf } from './wishes.ts';
	import { keepUsed, keptUsed, type UsedProposal } from './used-proposal.ts';
	import {
		DESCRIBED_SEARCH_ORDER,
		MAX_DESCRIPTION_CHARS,
		type DescribedWishes
	} from './describe.ts';

	type Props = {
		/** 'save': the page saves when the proposal is used; 'fill': it only fills the form. */
		mode: 'save' | 'fill';
		onapply: (described: DescribedWishes) => void | Promise<void>;
		/** Extra classes for the section, e.g. 'card'. */
		class?: string;
		/**
		 * The wishes and weights as they are now. With them the proposal shows only
		 * what changes, from what to what, and can be undone after it is used.
		 */
		before?: () => { search: SearchInput; weights: Weights };
		/** Shown as one row that opens at a tap. */
		folded?: boolean;
		/** The member, to keep a used proposal's undo while they look at other pages. */
		owner?: string;
	};

	let { mode, onapply, class: extra = '', before, folded = false, owner }: Props = $props();

	let text = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let proposal = $state<DescribedWishes | null>(null);
	let undone = $state(false);
	/** The used proposal, and what it replaced; also from earlier in this visit. */
	// svelte-ignore state_referenced_locally
	let used = $state.raw<UsedProposal | null>(keptUsed(owner));
	let applied = $state(false);
	// svelte-ignore state_referenced_locally
	let open = $state(used !== null);
	/** Whether something changed after the proposal was used was left as it is by the undo. */
	let keptLater = $state(false);
	/** The wishes and weights as they are, also after a change while the proposal is open. */
	let now = $derived(proposal || used ? (before?.() ?? null) : null);
	/** What an undo would put back: not what the member has changed since. */
	let undoable = $derived(used && now ? undoOf(used.proposal, used.previous, now) : null);

	let submitButton: HTMLButtonElement | undefined = $state();
	let outcome: HTMLParagraphElement | undefined = $state();

	function errorText(code: unknown): string {
		switch (code) {
			case 'empty':
				return m.wishes_describe_error_empty();
			case 'too_long':
				return m.wishes_describe_error_long({ max: String(MAX_DESCRIPTION_CHARS) });
			case 'nothing':
				return m.wishes_describe_error_nothing();
			default:
				return m.wishes_describe_error_failed();
		}
	}

	const searchLabel: Record<keyof SearchInput, () => string> = {
		rent_min: () => m.settings_rent_min(),
		rent_max: () => m.settings_rent_max(),
		over_budget_pct: () => m.settings_over_budget(),
		include_utilities: () => m.settings_include_utilities(),
		radius_km: () => m.settings_radius_nearest(),
		rooms_min: () => m.settings_rooms_min(),
		rooms_max: () => m.settings_rooms_max(),
		target_move_in: () => m.settings_move_in()
	};

	function searchValue(field: keyof SearchInput, value: unknown): string {
		switch (field) {
			case 'rent_min':
			case 'rent_max':
				return formatRent(value as number);
			case 'over_budget_pct':
				return `${value as number} %`;
			case 'include_utilities':
				return value ? m.listing_yes() : m.listing_no();
			case 'radius_km':
				return `${formatNumber(value as number)} km`;
			case 'target_move_in':
				return formatDate(value as string);
			default:
				return String(value);
		}
	}

	/** The value it had, short: the unit stands after the new one. */
	function earlierValue(field: keyof SearchInput, value: unknown): string {
		if (value === null) return m.wishes_describe_none();
		return typeof value === 'number' ? formatNumber(value) : searchValue(field, value);
	}

	/** What a proposal changes, from what to what when `now` says what it was. */
	function changes(
		{ search, weights }: DescribedWishes,
		now: { search: Partial<SearchInput>; weights: Partial<Weights> } | null
	) {
		const searchRows = DESCRIBED_SEARCH_ORDER.filter(
			(field) => field in search && (!now || now.search[field] !== search[field])
		).map((field) => ({
			key: field,
			label: searchLabel[field](),
			earlier: now ? earlierValue(field, now.search[field] ?? null) : null,
			value: searchValue(field, search[field])
		}));
		const weightRows = (Object.keys(weights) as WeightField[])
			.filter((field) => !now || now.weights[field] !== weights[field])
			.map((field) => ({
				key: field,
				label: factorLabel[field.replace('weight_', '') as Factor](),
				earlier: now ? String(now.weights[field]) : null,
				value: m.wishes_describe_weight_value({ weight: String(weights[field]) })
			}));
		return [...searchRows, ...weightRows];
	}

	const rows = $derived(proposal ? changes(proposal, now) : []);
	/** What the used proposal changed, as long as it can be read beside the form. */
	const usedRows = $derived(used ? changes(used.proposal, used.previous) : []);
	const weightsChanged = $derived(usedRows.some((row) => row.key.startsWith('weight_')));

	/** Remembers what was used, or that nothing is left to undo. */
	function setUsed(value: UsedProposal | null) {
		used = value;
		if (owner) keepUsed(owner, value);
	}

	/** The values the proposal's fields have now. */
	function replacedBy(described: DescribedWishes): DescribedWishes | null {
		if (!now) return null;
		const { search, weights } = now;
		const pick = <T extends object>(from: T, keys: object) =>
			Object.fromEntries(Object.keys(keys).map((key) => [key, from[key as keyof T]])) as Partial<T>;
		return {
			search: pick(search, described.search),
			weights: pick(weights, described.weights),
			unused: []
		};
	}

	// The pressed button goes away with the proposal: the keyboard goes on to what took its place.
	async function apply() {
		if (!proposal) return;
		const previous = replacedBy(proposal);
		const suggested = proposal;
		await onapply(suggested);
		setUsed(previous && { proposal: suggested, previous });
		applied = true;
		undone = false;
		proposal = null;
		await tick();
		outcome?.focus({ preventScroll: true });
	}

	async function undo() {
		if (!undoable) return;
		const { kept, ...earlier } = undoable;
		await onapply(earlier);
		keptLater = kept;
		setUsed(null);
		applied = false;
		undone = true;
		await tick();
		outcome?.focus({ preventScroll: true });
	}

	async function discard() {
		proposal = null;
		await tick();
		submitButton?.focus({ preventScroll: true });
	}
</script>

{#if folded}
	<details class="describe collapsible {extra}" bind:open>
		<summary>
			<h2 id="describe-title">{m.wishes_describe_title()}</h2>
			<span class="fold-hint muted">{m.wishes_describe_fold_hint()}</span>
		</summary>
		{@render body()}
	</details>
{:else}
	<section class="describe {extra}" aria-labelledby="describe-title">
		<h2 id="describe-title">{m.wishes_describe_title()}</h2>
		{@render body()}
	</section>
{/if}

{#snippet changeList(list: typeof rows)}
	<dl>
		{#each list as row (row.key)}
			<div>
				<dt>{row.label}</dt>
				<dd class="figure">
					{#if row.earlier !== null}
						<span class="earlier" aria-live="off">{row.earlier}</span>
						<span aria-hidden="true">→</span>
						<span class="visually-hidden">{m.wishes_describe_becomes()}</span>
					{/if}
					<span class="new">{row.value}</span>
				</dd>
			</div>
		{/each}
	</dl>
{/snippet}

{#snippet body()}
	<div class="body">
		<form
			method="POST"
			action="?/describe"
			data-autosave="off"
			use:enhance={() => {
				busy = true;
				error = null;
				applied = false;
				undone = false;
				setUsed(null);
				return ({ result }) => {
					busy = false;
					if (result.type === 'success' && result.data?.described) {
						proposal = result.data.described as DescribedWishes;
					} else if (result.type === 'failure') {
						proposal = null;
						error = errorText(result.data?.describeError);
					} else {
						proposal = null;
						error = errorText('failed');
					}
				};
			}}
		>
			<label for="describe-text">{m.wishes_describe_label()}</label>
			<textarea
				id="describe-text"
				name="description"
				rows="3"
				maxlength={MAX_DESCRIPTION_CHARS}
				placeholder={m.wishes_describe_placeholder()}
				aria-describedby="describe-note"
				bind:value={text}></textarea>
			<p class="muted small" id="describe-note">{m.wishes_describe_note()}</p>
			<button
				type="submit"
				class="secondary"
				bind:this={submitButton}
				disabled={busy || text.trim() === ''}
			>
				<AiButtonLabel
					working={busy}
					idle={m.wishes_describe_button()}
					busy={m.wishes_describe_reading()}
				/>
			</button>
			<AiSlow working={busy} />
		</form>

		<div aria-live="polite">
			{#if error}
				<p class="error" role="alert">{error}</p>
			{:else if proposal}
				<div class="proposal">
					{#if rows.length > 0}
						<p class="lead">
							<AiMark />{now ? m.wishes_describe_changes() : m.wishes_describe_filled()}
						</p>
						{@render changeList(rows)}
					{:else}
						<p>
							{now && (Object.keys(proposal.search).length || Object.keys(proposal.weights).length)
								? m.wishes_describe_same()
								: m.wishes_describe_error_nothing()}
						</p>
					{/if}
					{#if proposal.unused.length > 0}
						<p class="lead">{m.wishes_describe_unused()}</p>
						<ul>
							{#each proposal.unused as note, i (i)}<li>{note}</li>{/each}
						</ul>
					{/if}
					{#if Object.keys(proposal.weights).length > 0}
						<p class="muted small">{m.wishes_describe_weights_note()}</p>
					{/if}
					<div class="proposal-actions">
						{#if rows.length > 0}
							<button type="button" onclick={apply}>
								{mode === 'save' ? m.wishes_describe_apply_save() : m.wishes_describe_apply_fill()}
							</button>
						{/if}
						<button type="button" class="link" onclick={discard}>
							{m.wishes_describe_discard()}
						</button>
					</div>
				</div>
			{:else if applied || undone || used}
				<p class="success" role="status" tabindex="-1" bind:this={outcome}>
					{undone
						? keptLater
							? m.wishes_describe_undone_kept()
							: m.wishes_describe_undone()
						: mode === 'save'
							? m.wishes_describe_applied_save()
							: m.wishes_describe_applied_fill()}
				</p>
				{#if usedRows.length > 0}
					<div class="proposal used">
						<p class="lead">{m.wishes_describe_changed()}</p>
						{@render changeList(usedRows)}
						{#if weightsChanged}
							<p class="muted small">
								{m.wishes_describe_weights_note()}
								<a href={resolve('/(app)')}>{m.wishes_show_homes()}</a>
							</p>
						{/if}
					</div>
				{/if}
				{#if undoable}
					<button type="button" class="secondary" onclick={undo}>{m.feed_undo()}</button>
				{/if}
			{/if}
		</div>
	</div>
{/snippet}

<style>
	.describe,
	.body {
		display: grid;
		gap: 0.6rem;
	}

	details.describe:not([open]) {
		gap: 0;
	}

	@media (scripting: none) {
		.describe {
			display: none;
		}
	}

	h2 {
		margin: 0;
		font-size: 1.05rem;
	}

	form {
		display: grid;
		gap: 0.45rem;
		margin: 0;
	}

	textarea {
		width: 100%;
		min-height: 5rem;
		resize: vertical;
	}

	form p {
		margin: 0;
	}

	form button {
		justify-self: start;
		min-height: 2.75rem;
	}

	.proposal {
		display: grid;
		gap: 0.5rem;
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
		background: var(--color-bg);
	}

	.proposal p {
		margin: 0;
	}

	/* Used: a record of what was done, no longer something to answer. */
	.used {
		border-style: solid;
		margin-bottom: 0.6rem;
	}

	.lead {
		font-weight: 600;
	}

	dl {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	.fold-hint {
		font-size: 0.875rem;
	}

	.success:focus {
		outline: none;
	}

	.earlier {
		color: var(--color-muted);
	}

	.new {
		white-space: nowrap;
	}

	dl div {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 1rem;
	}

	dt {
		color: var(--color-muted);
	}

	dd {
		margin: 0;
		margin-inline-start: auto;
		text-align: right;
	}

	ul {
		margin: 0;
		padding-left: 1.2rem;
	}

	.proposal-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	.proposal-actions button {
		min-height: 2.75rem;
	}
</style>
