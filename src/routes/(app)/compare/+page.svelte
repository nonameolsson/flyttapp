<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let rowLabels = $derived(new Map(data.rows.map((row) => [row.key, row.label])));

	// ---- The AI summary of the differences (issue #161) ----

	let summarizing = $state(false);
	let claims = $derived(form && 'claims' in form ? form.claims : null);
	let summaryError = $derived(form && 'summaryError' in form ? form.summaryError : null);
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
		<form
			method="POST"
			action="?/summarize&ids={data.ids}"
			use:enhance={({ cancel }) => {
				// The button stays focusable while busy, so a second press is ignored here.
				if (summarizing) {
					cancel();
					return;
				}
				summarizing = true;
				return async ({ update }) => {
					// Nothing on the page changed, so nothing is loaded again.
					await update({ reset: false, refreshAll: false });
					summarizing = false;
				};
			}}
		>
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

	{#each data.rows as { key, label, values, best } (key)}
		<div class="crow" role="row" id="row-{key}">
			<span class="label box-label" role="rowheader">{label}</span>
			{#each values as value, i (i)}
				<span class="cell" role="cell" class:missing={value === null} class:best={best.includes(i)}>
					{value ?? m.listing_missing()}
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

	.crow:target {
		background: var(--color-warn-tint);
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

	.cell.missing {
		color: var(--color-muted);
		font-family: var(--font-body);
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
