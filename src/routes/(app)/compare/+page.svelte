<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { layoutRows, type CompareGroupKey } from '#lib/listings/compare-rows.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageProps } from './$types';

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
		// and its content can take focus only once a frame has been drawn open.
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const row = document.getElementById(`row-${key}`);
				row?.focus({ preventScroll: true });
				row?.scrollIntoView({ block: 'center' });
			})
		);
	}

	/** This page without one of the homes. */
	const without = (id: string) =>
		`${resolve('/(app)/compare')}?ids=${data.columns
			.filter((column) => column.id !== id)
			.map((column) => column.id)
			.join(',')}`;

	// ---- The AI summary of the differences (issue #161) ----

	let summarizing = $state(false);
	/** The latest answer in this tab, and which homes it is about. */
	let latest = $state<{ ids: string; answer: ActionData } | null>(null);
	// `form` only holds an answer when the page was posted without JavaScript.
	let answer = $derived(latest?.ids === data.ids ? latest.answer : form);
	let claims = $derived(answer && 'claims' in answer ? answer.claims : null);
	let summaryError = $derived(answer && 'summaryError' in answer ? answer.summaryError : null);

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
		return ({ result }) => {
			summarizing = false;
			latest = {
				ids,
				answer:
					(result.type === 'success' || result.type === 'failure') && result.data
						? result.data
						: { summaryError: 'failed' }
			};
		};
	};
</script>

<svelte:head>
	<title>{m.compare_title()} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	<a href="{resolve('/(app)')}?view=saved">{m.compare_back()}</a>
</p>
<h1>{m.compare_title()}</h1>

{#if data.summaryAvailable}
	<section class="differences">
		<form method="POST" action="?/summarize&ids={data.ids}" use:enhance={summarize}>
			<button class="secondary" aria-disabled={summarizing} aria-describedby="differences-privacy">
				<!-- Both labels hold the width, so the button keeps its size while busy. -->
				<span class="label-idle" class:off={summarizing}>{m.compare_summary_button()}</span>
				<span class="label-busy" class:off={!summarizing}>{m.compare_summary_working()}</span>
			</button>
			<p class="muted small" id="differences-privacy">{m.compare_summary_privacy()}</p>
		</form>
		<div aria-live="polite" aria-busy={summarizing}>
			{#if summarizing}
				<p class="muted small wait">{m.compare_summary_wait()}</p>
			{:else if claims}
				<p class="box-label">{m.compare_summary_label()}</p>
				<ul class="claims">
					{#each claims as claim, i (i)}
						<li>
							{claim.text}
							<a
								class="source small"
								href="#row-{claim.row}"
								aria-label={m.compare_summary_source({ row: rowLabels.get(claim.row) ?? '' })}
								onclick={() => unfold(claim.row)}
							>
								{rowLabels.get(claim.row)}
							</a>
						</li>
					{/each}
				</ul>
			{:else if summaryError}
				<p class="error">
					{summaryError === 'off' ? m.compare_summary_off() : m.compare_summary_failed()}
				</p>
			{/if}
		</div>
	</section>
{/if}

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
					{#if image}<img src={image} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
				</span>
			{/each}
		</div>
	{/if}
	<div class="crow head" role="row" bind:offsetHeight={namesHeight}>
		<span class="label" role="columnheader"></span>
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
			{#each group.rows as { key, label, values, best, words, missing } (key)}
				<div class="crow" role="row" class:words id="row-{key}" tabindex="-1">
					<span class="label box-label" role="rowheader">{label}</span>
					{#each values as value, i (i)}
						<span class="cell" role="cell" class:best={best.includes(i)}>
							{#if value !== null}
								{value}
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
			{#each layout.same as { key, label, values, missing } (key)}
				<div id="row-{key}" tabindex="-1">
					<dt class="box-label">{label}</dt>
					<dd class:muted={values[0] === null}>
						{values[0] ?? missing ?? m.listing_missing()}
					</dd>
				</div>
			{/each}
		</dl>
	</details>
{/if}

<style>
	.back {
		margin: 0 0 0.5rem;
	}

	.differences {
		margin-bottom: 1rem;
	}

	.differences form {
		gap: 0.35rem;
		justify-items: start;
		margin-bottom: 0.75rem;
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

	.wait,
	.best-hint {
		margin: 0;
	}

	.best-hint {
		margin-bottom: 0.4rem;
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

	.photos img {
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
</style>
