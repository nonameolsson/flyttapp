<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let rowLabels = $derived(new Map(data.rows.map((row) => [row.key, row.label])));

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
<p class="muted">{m.compare_intro()}</p>

{#if data.summaryAvailable}
	<section class="differences">
		<form method="POST" action="?/summarize&ids={data.ids}" use:enhance={summarize}>
			<button class="secondary" aria-disabled={summarizing} aria-describedby="differences-privacy">
				{summarizing ? m.compare_summary_working() : m.compare_summary_button()}
			</button>
			<p class="muted small" id="differences-privacy">{m.compare_summary_privacy()}</p>
		</form>
		<div aria-live="polite" aria-busy={summarizing}>
			{#if claims}
				<p class="box-label">{m.compare_summary_label()}</p>
				<p class="claims">
					{#each claims as claim, i (i)}
						{i > 0 ? ' ' : ''}{claim.text}
						<a
							class="source small"
							href="#row-{claim.row}"
							aria-label={m.compare_summary_source({ row: rowLabels.get(claim.row) ?? '' })}
						>
							{rowLabels.get(claim.row)}
						</a>
					{/each}
				</p>
			{:else if summaryError}
				<p class="error">
					{summaryError === 'off' ? m.compare_summary_off() : m.compare_summary_failed()}
				</p>
			{/if}
		</div>
	</section>
{/if}

<div
	class="compare card"
	role="table"
	aria-label={m.compare_title()}
	style:--cols={data.columns.length}
>
	<div class="crow head" role="row">
		<span class="label" role="columnheader"></span>
		{#each data.columns as { id, name, image, area } (id)}
			<span class="cell" role="columnheader">
				{#if image}
					<img src={image} alt="" loading="lazy" referrerpolicy="no-referrer" />
				{/if}
				<a href={resolve('/(app)/listings/[id]', { id })}>{name}</a>
				{#if area}<span class="muted small">{area}</span>{/if}
			</span>
		{/each}
	</div>

	{#each data.rows as { key, label, values, best, words } (key)}
		<div class="crow" role="row" class:words id="row-{key}">
			<span class="label box-label" role="rowheader">{label}</span>
			{#each values as value, i (i)}
				<span class="cell" role="cell" class:best={best.includes(i)}>
					{#if value === null}
						<span class="badge muted">{m.listing_missing()}</span>
					{:else}
						{value}
					{/if}
					{#if best.includes(i)}<span class="visually-hidden">({m.compare_best()})</span>{/if}
				</span>
			{/each}
		</div>
	{/each}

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
</div>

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

	.claims {
		margin: 0.2rem 0 0;
		max-width: 65ch;
	}

	/* The row a sentence rests on: a link down to it in the table. */
	.source {
		color: var(--color-muted);
		white-space: nowrap;
	}

	/* Inside the row, since the table clips what is outside it. */
	.crow:target {
		outline: 2px solid var(--color-carbon);
		outline-offset: -2px;
	}

	.compare {
		padding: 0;
		overflow: hidden;
	}

	/* Phone: each row's label sits above its values, side by side. */
	.crow {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		border-top: 1px solid var(--color-border);
	}

	.crow.head {
		border-top: none;
		align-items: end;
	}

	.label {
		grid-column: 1 / -1;
		padding: 0.5rem 0.6rem 0;
	}

	.head .label {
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

	.head .cell {
		padding-top: 0.6rem;
		font-family: var(--font-body);
		font-weight: 700;
		line-height: 1.25;
	}

	.head img {
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		border: 1px solid var(--color-keyline);
	}

	.cell .badge {
		align-self: start;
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
		.head .label {
			display: block;
			grid-column: auto;
			padding: 0.6rem;
			align-self: center;
		}

		.cell {
			padding: 0.6rem;
			border-left: 1px dashed var(--color-border);
		}
	}
</style>
