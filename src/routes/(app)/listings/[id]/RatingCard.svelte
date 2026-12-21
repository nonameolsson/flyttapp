<script lang="ts">
	// The household rating after a viewing (spec 7.15): each member rates on
	// their own, and once both have, the card shows where they agree. The
	// database hides the other member's values until this member has rated.
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatNumber } from '#lib/listings/labels.ts';
	import {
		agreement,
		MAX_RATING_COMMENT,
		RATING_ASPECTS,
		RATING_STEPS,
		ratingLabel,
		ratingValues,
		type AspectAgreement,
		type ListingRatings,
		type RatingField
	} from '#lib/ratings.ts';

	type Props = {
		ratings: ListingRatings;
		/** The other member's name, or null in a household of one. */
		otherName: string | null;
		/** Shown at the top of the page after the viewing: "How was the viewing?" */
		prompt?: boolean;
		error?: 'empty' | 'invalid' | 'personnummer' | null;
		saved?: boolean;
	};

	let { ratings, otherName, prompt = false, error = null, saved = false }: Props = $props();

	let mine = $derived(ratings.mine);
	let other = $derived(ratings.other);
	let both = $derived(Boolean(mine && other?.revealed));
	let editing = $state(false);
	let showForm = $derived(!mine || editing);

	let initial = $derived(ratingValues(mine ?? {}));
	let detailsOpen = $derived(RATING_ASPECTS.some((aspect) => initial[aspect] !== null));
	let result = $derived(
		both && mine && other ? agreement(ratingValues(mine), ratingValues(other)) : null
	);
	let otherLabel = $derived(otherName ?? m.member_unknown());

	function list(items: string[]): string {
		return new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(items);
	}

	function aspectName(item: AspectAgreement): string {
		return ratingLabel[item.aspect]().toLocaleLowerCase(getLocale());
	}

	function value(n: number | null): string {
		return n === null ? '–' : String(n);
	}

	function confirmDelete(event: SubmitEvent) {
		if (!confirm(m.rating_delete_confirm())) event.preventDefault();
	}

	const errorText = {
		empty: () => m.rating_error_empty(),
		invalid: () => m.rating_error_invalid(),
		personnummer: () => m.rating_error_personnummer()
	};
</script>

{#snippet steps(field: RatingField)}
	<fieldset class="rating-row" class:overall={field === 'overall'}>
		<legend>{ratingLabel[field]()}</legend>
		<div class="rating-steps">
			{#each RATING_STEPS as step (step)}
				<label class="rating-step">
					<input
						type="radio"
						name={field}
						value={step}
						checked={initial[field] === step}
						aria-label={m.rating_step_of({ value: step })}
					/>
					<span aria-hidden="true">{step}</span>
				</label>
			{/each}
			<label class="rating-step none">
				<input
					type="radio"
					name={field}
					value=""
					checked={initial[field] === null}
					aria-label={m.rating_none()}
				/>
				<span aria-hidden="true">–</span>
			</label>
		</div>
	</fieldset>
{/snippet}

<div class="rating-card" class:prompt>
	<h3>{prompt ? m.rating_prompt_title() : m.rating_title()}</h3>

	{#if showForm}
		{#if !mine}
			<p class="muted small intro">{m.rating_intro()}</p>
		{/if}
		{#if other && !other.revealed && otherName}
			<p class="turn small" role="status">
				<strong>{m.rating_other_rated({ name: otherName })}</strong>
				{m.rating_other_rated_hint()}
			</p>
		{/if}
		<form
			method="POST"
			action="?/rate"
			class="rating-form"
			use:enhance={() =>
				async ({ result: actionResult, update }) => {
					await update({ reset: false });
					if (actionResult.type === 'success') editing = false;
				}}
		>
			{@render steps('overall')}
			<p class="muted small scale">{m.rating_scale_hint()}</p>
			<details class="aspects" open={detailsOpen}>
				<summary>{m.rating_aspects_title()}</summary>
				{#each RATING_ASPECTS as aspect (aspect)}
					{@render steps(aspect)}
				{/each}
			</details>
			<label class="comment">
				{m.rating_comment()}
				<textarea name="comment" rows="2" maxlength={MAX_RATING_COMMENT}
					>{mine?.comment ?? ''}</textarea
				>
			</label>
			<div class="actions">
				<button type="submit">{m.rating_save()}</button>
				{#if editing}
					<button type="button" class="link" onclick={() => (editing = false)}>
						{m.rating_cancel()}
					</button>
				{/if}
			</div>
			{#if error}<p class="error" role="alert">{errorText[error]()}</p>{/if}
		</form>
	{:else if mine}
		{#if saved}<p class="success small" role="status">{m.rating_saved()}</p>{/if}
		{#if result && other}
			<!-- Both have rated: overall side by side, then where you agree and differ. -->
			<table class="agreement">
				<thead>
					<tr>
						<th scope="col"><span class="visually-hidden">{m.rating_overall()}</span></th>
						<th scope="col">{m.rating_you()}</th>
						<th scope="col">{otherLabel}</th>
					</tr>
				</thead>
				<tbody>
					<tr class="overall">
						<th scope="row">{m.rating_overall()}</th>
						<td>{value(mine.overall)}</td>
						<td>{value(other.overall)}</td>
					</tr>
					{#each [...result.agree, ...result.differ, ...result.missing] as item (item.aspect)}
						<tr class={item.state}>
							<th scope="row">{ratingLabel[item.aspect]()}</th>
							<td>{value(item.a)}</td>
							<td>{value(item.b)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if result.overallMean !== null}
				<p class="mean">{m.rating_mean_both({ mean: formatNumber(result.overallMean) })}</p>
			{/if}
			{#if result.agree.length > 0}
				<p class="small">{m.rating_agree({ aspects: list(result.agree.map(aspectName)) })}</p>
			{/if}
			{#if result.differ.length > 0}
				<p class="small differ-line">
					{m.rating_differ({
						aspects: list(
							result.differ.map((item) =>
								m.rating_differ_item({
									aspect: aspectName(item),
									a: value(item.a),
									b: value(item.b)
								})
							)
						)
					})}
				</p>
			{/if}
			{#if mine.comment || other.comment}
				<h4 class="box-label">{m.rating_comments()}</h4>
				<ul class="comments">
					{#if mine.comment}
						<li><span class="who">{m.rating_you()}</span>{mine.comment}</li>
					{/if}
					{#if other.comment}
						<li><span class="who">{otherLabel}</span>{other.comment}</li>
					{/if}
				</ul>
			{/if}
		{:else}
			<p class="mine">
				{mine.overall !== null
					? m.rating_mine({ overall: mine.overall })
					: m.rating_mine_no_overall()}
			</p>
			{#if otherName}
				<p class="muted small">{m.rating_other_waiting({ name: otherName })}</p>
			{/if}
		{/if}
		<div class="actions">
			<button type="button" class="link" onclick={() => (editing = true)}>
				{m.rating_edit()}
			</button>
			<form method="POST" action="?/deleteRating" use:enhance onsubmit={confirmDelete}>
				<button type="submit" class="link">{m.rating_delete()}</button>
			</form>
		</div>
		{#if error}<p class="error" role="alert">{errorText[error]()}</p>{/if}
	{/if}
</div>

<style>
	.rating-card h3 {
		margin: 0 0 0.6rem;
		font-size: 1.05rem;
	}

	.rating-card.prompt h3 {
		font-family: var(--font-body);
		text-transform: none;
		letter-spacing: 0;
		font-size: 1.25rem;
	}

	.intro,
	.scale {
		margin: 0 0 0.6rem;
	}

	.turn {
		margin: 0 0 0.75rem;
		padding: 0.5rem 0.65rem;
		border-left: 3px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	.rating-form {
		margin: 0;
		gap: 0.6rem;
	}

	.rating-row {
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.rating-row legend {
		padding: 0;
		margin-bottom: 0.3rem;
		font-size: 0.9rem;
	}

	.rating-row.overall legend {
		font-family: var(--font-label);
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	/* Five punched squares and an empty one: coarse on purpose, not a slider. */
	.rating-steps {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr)) minmax(0, 0.8fr);
		gap: 0.3rem;
		max-width: 22rem;
	}

	.rating-step {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 2.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		cursor: pointer;
	}

	.rating-step input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.rating-step.none {
		color: var(--color-muted);
		border-style: dashed;
	}

	.rating-step:has(input:checked) {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.rating-step.none:has(input:checked) {
		background: transparent;
		border-color: var(--color-keyline);
		color: var(--color-text);
	}

	.rating-step:has(input:focus-visible) {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.rating-step:hover {
			border-color: var(--color-keyline);
		}
	}

	.rating-row.overall .rating-step {
		min-height: 3rem;
		font-size: 1.05rem;
	}

	.aspects {
		display: grid;
		gap: 0.6rem;
	}

	.aspects summary {
		min-height: 2.75rem;
		display: flex;
		align-items: center;
		font-size: 0.9rem;
		cursor: pointer;
	}

	.aspects[open] {
		padding-bottom: 0.25rem;
	}

	.aspects[open] .rating-row + .rating-row {
		margin-top: 0.6rem;
	}

	.comment {
		display: grid;
		gap: 0.3rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
		margin-top: 0.5rem;
	}

	.actions form {
		margin: 0;
	}

	.actions .link {
		min-height: 2.75rem;
	}

	.mine {
		margin: 0 0 0.25rem;
		font-weight: 600;
	}

	.agreement {
		width: 100%;
		max-width: 24rem;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	.agreement th,
	.agreement td {
		padding: 0.3rem 0.4rem;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		font-weight: 400;
	}

	.agreement thead th {
		font-size: 0.8rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.agreement td {
		width: 4.5rem;
		text-align: center;
	}

	.agreement tr.overall th,
	.agreement tr.overall td {
		font-weight: 700;
	}

	/* Where you differ stands out; one-sided aspects step back. */
	.agreement tr.differ {
		background: var(--color-warn-tint);
	}

	.agreement tr.differ td {
		font-weight: 700;
	}

	.agreement tr.missing {
		color: var(--color-muted);
	}

	.mean {
		margin: 0.6rem 0 0.25rem;
		font-weight: 600;
	}

	.rating-card p.small {
		margin: 0.25rem 0;
	}

	.comments {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}

	.comments li {
		margin: 0;
		white-space: pre-line;
	}

	.comments .who {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
	}

	h4.box-label {
		margin: 0.75rem 0 0.3rem;
	}
</style>
