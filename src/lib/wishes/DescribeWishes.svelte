<!--
	"Describe it in your own words" (issue #158): a text field that asks the AI
	to fill in the wishes and weights, and the proposal it comes back with.
	Nothing is saved here: `onapply` hands the proposal to the page, which puts
	it in its own form. Shown only with JavaScript, since using the proposal
	fills fields in place.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { factorLabel, formatDate, formatNumber, formatRent } from '#lib/listings/labels.ts';
	import type { SearchInput, WeightField } from '#lib/preferences.ts';
	import type { Factor } from '#lib/scoring.ts';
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
	};

	let { mode, onapply, class: extra = '' }: Props = $props();

	let mounted = $state(false);
	onMount(() => (mounted = true));

	let text = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let proposal = $state<DescribedWishes | null>(null);
	let applied = $state(false);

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

	const rows = $derived.by(() => {
		if (!proposal) return [];
		const search = DESCRIBED_SEARCH_ORDER.filter((field) => field in proposal!.search).map(
			(field) => ({
				key: field,
				label: searchLabel[field](),
				value: searchValue(field, proposal!.search[field])
			})
		);
		const weights = (Object.keys(proposal.weights) as WeightField[]).map((field) => ({
			key: field,
			label: factorLabel[field.replace('weight_', '') as Factor](),
			value: m.wishes_describe_weight_value({ weight: String(proposal!.weights[field]) })
		}));
		return [...search, ...weights];
	});

	async function apply() {
		if (!proposal) return;
		await onapply(proposal);
		applied = true;
		proposal = null;
	}
</script>

{#if mounted}
	<section class="describe {extra}" aria-labelledby="describe-title">
		<h2 id="describe-title">{m.wishes_describe_title()}</h2>
		<form
			method="POST"
			action="?/describe"
			data-autosave="off"
			use:enhance={() => {
				busy = true;
				error = null;
				applied = false;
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
			<button type="submit" class="secondary" disabled={busy || text.trim() === ''}>
				{busy ? m.wishes_describe_reading() : m.wishes_describe_button()}
			</button>
		</form>

		<div aria-live="polite">
			{#if error}
				<p class="error" role="alert">{error}</p>
			{:else if proposal}
				<div class="proposal">
					{#if rows.length > 0}
						<p class="lead">{m.wishes_describe_filled()}</p>
						<dl>
							{#each rows as row (row.key)}
								<div>
									<dt>{row.label}</dt>
									<dd class="figure">{row.value}</dd>
								</div>
							{/each}
						</dl>
					{:else}
						<p>{m.wishes_describe_error_nothing()}</p>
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
						<button type="button" class="link" onclick={() => (proposal = null)}>
							{m.wishes_describe_discard()}
						</button>
					</div>
				</div>
			{:else if applied}
				<p class="success" role="status">
					{mode === 'save' ? m.wishes_describe_applied_save() : m.wishes_describe_applied_fill()}
				</p>
			{/if}
		</div>
	</section>
{/if}

<style>
	.describe {
		display: grid;
		gap: 0.6rem;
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

	.lead {
		font-weight: 600;
	}

	dl {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	dl div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	dt {
		color: var(--color-muted);
	}

	dd {
		margin: 0;
		text-align: right;
		white-space: nowrap;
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
