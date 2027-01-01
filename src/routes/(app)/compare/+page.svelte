<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { layoutRows, type CompareGroupKey } from '#lib/listings/compare-rows.ts';
	import type { CompareClaim } from '#lib/listings/compare-summary.ts';
	import { compareBackHref } from '#lib/nav/top-bar.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageProps } from './$types';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';

	let { data, form }: PageProps = $props();

	let rowLabels = $derived(new Map(data.rows.map((row) => [row.key, row.label])));

	// The rows that tell the homes apart, by group, and the equal ones folded.
	let layout = $derived(layoutRows(data.rows));
	let hasNotes = $derived(data.columns.some((column) => column.notes.length > 0));
	let groups = $derived(
		hasNotes && !layout.groups.some((group) => group.key === 'status')
			? [...layout.groups, { key: 'status' as const, rows: [] }]
			: layout.groups
	);
	let hasPhotos = $derived(data.columns.some((column) => column.image));

	const groupLabel: Record<Exclude<CompareGroupKey, 'score'>, () => string> = {
		costs: m.compare_group_costs,
		home: m.compare_group_home,
		place: m.compare_group_place,
		dates: m.compare_group_dates,
		rating: m.compare_group_rating,
		status: m.compare_group_status
	};

	/** The names stay in view; a row linked to stops below them. */
	let namesHeight = $state(64);
	let sameRows = $state<HTMLDetailsElement>();

	/** A sentence may rest on a row that is folded away: open it, then go there. */
	function unfold(key: string) {
		if (!sameRows || !layout.same.some((row) => row.key === key)) return;
		sameRows.open = true;
		// The browser's own jump comes before the fold has made room for the row,
		// and its content takes focus only once it is drawn: a frame or a few.
		const go = (framesLeft: number) => {
			const row = document.getElementById(`row-${key}`);
			row?.focus({ preventScroll: true });
			if (row && document.activeElement !== row && framesLeft > 0) {
				requestAnimationFrame(() => go(framesLeft - 1));
			} else {
				row?.scrollIntoView({ block: 'center' });
			}
		};
		requestAnimationFrame(() => go(20));
	}

	/** This page without one of the homes. */
	const without = (id: string) =>
		`${resolve('/(app)/compare')}?ids=${data.columns
			.filter((column) => column.id !== id)
			.map((column) => column.id)
			.join(',')}`;

	// ---- The AI summary of the differences (issue #161) ----

	type Answer = { claims: CompareClaim[] | null; error: 'off' | 'not_found' | 'failed' | null };

	const answerOf = (data: ActionData | undefined): Answer => ({
		claims: data && 'claims' in data ? (data.claims ?? null) : null,
		error: data && 'summaryError' in data ? (data.summaryError ?? null) : null
	});

	let summarizing = $state(false);
	/** The latest answer in this tab, and which homes it is about. */
	let latest = $state<(Answer & { ids: string }) | null>(null);
	// `form` only holds an answer when the page was posted without JavaScript.
	let answer = $derived(latest?.ids === data.ids ? latest : answerOf(form));
	let answerBox = $state<HTMLElement>();

	/** The sentence whose link was followed, so its row can lead back up to it. */
	let followed = $state<{ claim: number; row: string } | null>(null);

	const summarize: SubmitFunction<
		Extract<ActionData, { claims: unknown }>,
		Extract<ActionData, { summaryError: unknown }>
	> = ({ cancel }) => {
		// The button stays focusable while busy, so a second press is ignored here.
		if (summarizing) {
			cancel();
			return;
		}
		summarizing = true;
		const { ids } = data;
		// Not update(): it would move the focus from the button to the page's top.
		return async ({ result }) => {
			summarizing = false;
			const next = answerOf(
				(result.type === 'success' || result.type === 'failure') && result.data
					? result.data
					: { summaryError: 'failed' }
			);
			// A failed second try leaves the first summary where it is.
			const before = latest?.ids === ids ? latest.claims : null;
			latest = { ids, claims: next.claims ?? before, error: next.error };
			followed = null;
			// The answer lands above the button: bring its start into view if needed.
			await tick();
			if (answerBox && answerBox.getBoundingClientRect().top < 0) answerBox.scrollIntoView();
		};
	};
</script>

<svelte:head>
	<title>{m.compare_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in top-bar.ts -->
	<a class="tap" href={compareBackHref(data.columns)}>← {m.compare_back()}</a>
</p>
<h1>{m.compare_title()}</h1>

{#if data.missing > 0}
	<p class="gone">
		{m.compare_gone({ count: data.missing })}
		{#if data.columns.length < 2}{m.compare_gone_pick()}{/if}
	</p>
{/if}

{#snippet rowLabel(key: string, label: string, unit: string | undefined)}
	<span>
		{label}
		{#if unit}<span class="unit">({unit})</span>{/if}
	</span>
	{#if followed?.row === key}
		<a class="up" href="#claim-{followed.claim}">{m.compare_summary_up()}</a>
	{/if}
{/snippet}

{#if data.summaryAvailable}
	<section class="differences">
		<!-- Above the button, which keeps its place in the page (and the focus) when an answer lands. -->
		<div aria-live="polite" aria-busy={summarizing} bind:this={answerBox}>
			{#if answer.claims}
				<p class="box-label"><AiMark />{m.compare_summary_label()}</p>
				<ul class="claims">
					{#each answer.claims as claim, i (i)}
						<li>
							{claim.text}
							<a
								class="source small"
								id="claim-{i}"
								href="#row-{claim.row}"
								aria-label={m.compare_summary_source({ row: rowLabels.get(claim.row) ?? '' })}
								onclick={() => {
									followed = { claim: i, row: claim.row };
									unfold(claim.row);
								}}
							>
								{rowLabels.get(claim.row)}
							</a>
						</li>
					{/each}
				</ul>
			{/if}
			{#if answer.error && !summarizing}
				<p class="error">
					{answer.error === 'off' ? m.compare_summary_off() : m.compare_summary_failed()}
				</p>
			{/if}
		</div>
		<form method="POST" action="?/summarize&ids={data.ids}" use:enhance={summarize}>
			<button class="secondary" aria-disabled={summarizing} aria-describedby="differences-privacy">
				<!-- Both labels hold the width, so the button keeps its size while busy. -->
				<span class="label-idle" class:off={summarizing}>
					<AiMark />{answer.claims ? m.compare_summary_again() : m.compare_summary_button()}
				</span>
				<span class="label-busy" class:off={!summarizing}>
					<AiMark working={summarizing} />{m.compare_summary_working()}
				</span>
			</button>
			<p class="muted small" role="status">{summarizing ? m.compare_summary_wait() : ''}</p>
			<p class="muted small" id="differences-privacy">{m.compare_summary_privacy()}</p>
		</form>
	</section>
{/if}

{#if data.plansAvailable}
	<p class="plans">
		<a class="button secondary" href="{resolve('/(app)/compare/plans')}?ids={data.ids}">
			{m.compare_plans_open()}
		</a>
	</p>
{/if}

{#if data.columns.length > 0}
	<p class="muted small best-hint">{m.compare_intro()}</p>

	<div
		class="compare card"
		role="table"
		aria-label={m.compare_title()}
		style:--cols={data.columns.length}
		style:--names-height="{namesHeight}px"
	>
		{#if hasPhotos}
			<div class="crow photos" aria-hidden="true">
				<span class="label"></span>
				{#each data.columns as { id, image } (id)}
					<span class="cell">
						{#if image}<ListingPhoto src={image} />{/if}
					</span>
				{/each}
			</div>
		{/if}
		<div class="crow head" role="row" bind:offsetHeight={namesHeight}>
			<span class="label" role="cell"></span>
			{#each data.columns as { id, name } (id)}
				<span class="cell" role="columnheader">
					<a href={resolve('/(app)/listings/[id]', { id })}>{name}</a>
				</span>
			{/each}
		</div>

		{#each groups as group (group.key)}
			<div class="group" role="rowgroup">
				{#if group.key !== 'score'}
					<div role="row" class="part-title">
						<span role="rowheader" aria-colspan={data.columns.length + 1}>
							{groupLabel[group.key]()}
						</span>
					</div>
				{/if}
				{#each group.rows as { key, label, unit, values, remarks, best, words, missing } (key)}
					<div class="crow" role="row" class:words id="row-{key}" tabindex="-1">
						<span class="label box-label" role="rowheader">
							{@render rowLabel(key, label, unit)}
						</span>
						{#each values as value, i (i)}
							<span class="cell" role="cell" class:best={best.includes(i)}>
								{#if value !== null}
									{value}
									{#if remarks?.[i]}<span class="remark">{remarks[i]}</span>{/if}
								{:else if missing}
									<span class="muted not-yet">{missing}</span>
								{:else}
									<span class="badge muted">{m.listing_missing()}</span>
								{/if}
								{#if best.includes(i)}
									<span class="visually-hidden">({m.compare_best()})</span>
								{/if}
							</span>
						{/each}
					</div>
				{/each}
				{#if group.key === 'status' && hasNotes}
					<div class="crow crow-notes" role="row">
						<span class="label box-label" role="rowheader">{m.compare_notes()}</span>
						{#each data.columns as { id, notes } (id)}
							<span class="cell" role="cell">
								{#if notes.length === 0}
									<span class="muted">{m.compare_no_notes()}</span>
								{:else}
									{#each notes.slice(0, 2) as note, i (i)}
										<span class="note">
											{note.body}
											{#if note.author}<span class="muted small">· {note.author}</span>{/if}
										</span>
									{/each}
									{#if notes.length > 2}
										<a class="small" href={resolve('/(app)/listings/[id]', { id })}>
											{m.compare_more_notes({ count: notes.length - 2 })}
										</a>
									{/if}
								{/if}
							</span>
						{/each}
					</div>
				{/if}
			</div>
		{/each}

		<div class="crow actions" role="row">
			<span class="label" role="cell"></span>
			{#each data.columns as { id, name } (id)}
				<span class="cell" role="cell">
					<a
						class="button secondary"
						href={resolve('/(app)/listings/[id]', { id })}
						aria-label={m.compare_view_of({ name })}
					>
						{m.compare_view()}
					</a>
					{#if data.columns.length > 2}
						<!-- without() resolves the route. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a class="small drop" href={without(id)} aria-label={m.compare_drop_of({ name })}>
							{m.compare_drop()}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</span>
			{/each}
		</div>
	</div>

	{#if layout.same.length > 0}
		<details class="same card" bind:this={sameRows}>
			<summary>{m.compare_same({ count: layout.same.length })}</summary>
			<dl>
				{#each layout.same as { key, label, unit, values, remarks, missing } (key)}
					<div id="row-{key}" tabindex="-1">
						<dt class="box-label">{@render rowLabel(key, label, unit)}</dt>
						<dd class:muted={values[0] === null}>
							{values[0] ?? missing ?? m.listing_missing()}
							{#if remarks?.[0]}<span class="remark">{remarks[0]}</span>{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</details>
	{/if}
{/if}

<style>
	.back {
		margin: 0 0 0.5rem;
	}

	.differences {
		margin-bottom: 1rem;
		max-width: 44.5rem;
	}

	.differences form {
		gap: 0.35rem;
		justify-items: start;
		margin-block: 0.75rem;
	}

	.differences form p,
	.differences .box-label {
		margin: 0;
	}

	.differences button {
		display: inline-grid;
	}

	.label-idle,
	.label-busy {
		grid-area: 1 / 1;
	}

	.off {
		visibility: hidden;
	}

	.differences button[aria-disabled='true'] {
		color: var(--color-muted);
		border-style: dashed;
		cursor: progress;
	}

	.differences form p:empty {
		display: none;
	}

	.plans {
		margin: 0 0 1rem;
	}

	.best-hint {
		margin: 0 0 0.4rem;
	}

	.gone {
		margin: 0 0 1rem;
	}

	.claims {
		margin: 0.35rem 0 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.5rem;
		max-width: 65ch;
	}

	.claims li {
		margin: 0;
	}

	/* The row a sentence rests on: a link down to it in the table. */
	.source {
		display: inline-block;
		/* Room for a thumb without pushing the lines apart. */
		padding: 0.65rem 0.4rem;
		margin: -0.65rem -0.4rem;
		color: var(--color-muted);
	}

	/* A unit keeps its own case: m², not M². */
	.unit {
		text-transform: none;
		letter-spacing: 0;
	}

	.crow > .label:has(.up),
	.same dt:has(.up) {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 0.75rem;
	}

	/* From a row back up to the sentence that led to it. */
	.up {
		padding: 0.65rem 0.4rem;
		margin: -0.65rem -0.4rem;
		font-family: var(--font-body);
		font-size: 0.875rem;
		font-weight: 400;
		letter-spacing: 0;
		text-transform: none;
	}

	.remark {
		font-family: var(--font-body);
		font-size: 0.875rem;
		font-weight: 400;
		color: var(--color-error);
	}

	/* Inside the row, since the table clips what is outside it. */
	.crow:target,
	.same div:target {
		outline: 2px solid var(--color-carbon);
		outline-offset: -2px;
	}

	.crow[tabindex] {
		scroll-margin-top: var(--names-height);
	}

	/* clip, not hidden: hidden would stop the names from sticking. */
	.compare {
		padding: 0;
		overflow: clip;
	}

	/* Phone: each row's label sits above its values, side by side. */
	.crow {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		border-top: 1px solid var(--color-border);
	}

	.crow.photos {
		border-top: none;
	}

	/* The names stay under the header's tabs, so a value always has a home. */
	.crow.head {
		position: sticky;
		top: var(--app-tabs-height);
		z-index: 1;
		border-top: none;
		border-bottom: 1px solid var(--color-keyline);
		background: var(--color-surface);
	}

	.crow.head + .group > .crow:first-child {
		border-top: none;
	}

	.part-title {
		padding: 0.9rem 0.6rem 0;
		border-top: 1px solid var(--color-border);
		font-weight: 700;
	}

	.part-title + .crow {
		border-top: none;
	}

	.label {
		grid-column: 1 / -1;
		padding: 0.5rem 0.6rem 0;
	}

	.head .label,
	.photos .label,
	.actions .label {
		display: none;
	}

	.cell {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.25rem 0.6rem 0.5rem;
		min-width: 0;
		overflow-wrap: anywhere;
		hyphens: auto;
		hyphenate-limit-chars: 10 4 4;
		font-family: var(--font-carbon);
		color: var(--color-text);
	}

	.cell + .cell {
		border-left: 1px dashed var(--color-border);
	}

	.photos .cell {
		padding-block: 0.6rem 0;
	}

	.head .cell {
		padding-block: 0.5rem;
		font-family: var(--font-body);
		font-weight: 700;
		line-height: 1.25;
	}

	.photos :global(img) {
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		border: 1px solid var(--color-keyline);
	}

	.cell .badge {
		align-self: start;
	}

	.not-yet {
		font-family: var(--font-body);
		font-size: 0.875rem;
	}

	.actions .cell {
		align-items: start;
		gap: 0.25rem;
		padding-block: 0.75rem;
		font-family: var(--font-body);
	}

	.drop {
		padding-block: 0.6rem;
	}

	.same {
		padding: 0;
	}

	.same summary {
		padding: 0.75rem 0.6rem;
		font-weight: 700;
		cursor: pointer;
	}

	.same dl {
		margin: 0;
	}

	.same dl div {
		padding: 0.5rem 0.6rem;
		border-top: 1px solid var(--color-border);
	}

	.same dd {
		margin: 0;
	}

	/* Words, not a figure: the narrower body type, so they fit three abreast. */
	.words .cell {
		font-family: var(--font-body);
		font-size: 0.875rem;
	}

	/* The best value of a row carries the lamp's light. */
	.cell.best {
		font-weight: 700;
		color: var(--color-carbon);
		box-shadow: inset 0 -3px 0 var(--color-light);
	}

	.crow-notes .cell {
		font-family: var(--font-body);
		gap: 0.4rem;
	}

	.note {
		white-space: pre-line;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	/* Three homes on the narrowest phones: the words need every pixel. */
	@media (max-width: 24rem) {
		.label,
		.cell {
			padding-inline: 0.4rem;
		}

		.cell .badge {
			padding-inline: 0.25rem;
			letter-spacing: 0.04em;
		}
	}

	/* Wider screens: a label column on the left. */
	@media (min-width: 40rem) {
		.crow {
			grid-template-columns: 11rem repeat(var(--cols), minmax(0, 1fr));
		}

		.label,
		.head .label,
		.photos .label,
		.actions .label {
			display: block;
			grid-column: auto;
			padding: 0.6rem;
			align-self: center;
		}

		.same dl div {
			display: grid;
			grid-template-columns: 10.4rem 1fr;
			align-items: baseline;
			gap: 0.6rem;
		}

		.cell {
			padding: 0.6rem;
			border-left: 1px dashed var(--color-border);
		}
	}

	/* The table fills the desktop frame; the photos keep to a band. */
	@media (min-width: 64rem) {
		.crow {
			grid-template-columns: 14rem repeat(var(--cols), minmax(0, 1fr));
		}

		.photos :global(img) {
			aspect-ratio: auto;
			height: 11rem;
		}

		.same dl div {
			grid-template-columns: 13.4rem 1fr;
		}
	}
</style>
