<script lang="ts">
	// Variant 2, "step rail": the search's five steps run across the tag, the
	// way they do on the listing page, and a tap on a step sets it. Endings and
	// "remove" sit behind "More" in the tag's actions.
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { statusLabel } from '#lib/listings/labels.ts';
	import { instantToLocal, STATUS_STEPS, stepIndex } from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		id: string;
		name: string;
		status: ListingStatusName;
		viewingAt: string | null;
		timeZone: string;
	};

	let { id, name, status, viewingAt, timeZone }: Props = $props();

	let picked = $derived<ListingStatusName>(status);
	let ended = $derived(status === 'rejected' || status === 'declined');
	let viewing = $derived(viewingAt ? instantToLocal(viewingAt, timeZone) : '');

	const shortLabel: Partial<Record<ListingStatusName, () => string>> = {
		viewing_booked: m.status_short_viewing_booked,
		signed: m.status_short_signed
	};
</script>

<div class="rail" class:ended>
	<form
		method="POST"
		action="?/status"
		use:enhance={() =>
			async ({ update }) =>
				update({ reset: false })}
	>
		<input type="hidden" name="id" value={id} />
		<fieldset>
			<legend class="visually-hidden">{m.feed_status_of({ name })}</legend>
			<ol>
				{#each STATUS_STEPS as step, i (step)}
					<li class:done={i < stepIndex(picked)} class:current={picked === step}>
						<label>
							<input
								type="radio"
								name="status"
								value={step}
								bind:group={picked}
								aria-label={statusLabel[step]()}
								onchange={(event) => {
									if (step !== 'viewing_booked') event.currentTarget.form?.requestSubmit();
								}}
							/>
							<span aria-hidden="true">{(shortLabel[step] ?? statusLabel[step])()}</span>
						</label>
					</li>
				{/each}
			</ol>
		</fieldset>
		{#if picked === 'viewing_booked' && (status !== 'viewing_booked' || !viewingAt)}
			<div class="viewing">
				<label>
					{m.status_viewing_at()}
					<input type="datetime-local" name="viewing_at" value={viewing} />
				</label>
				<button type="submit">{m.status_viewing_save()}</button>
			</div>
		{/if}
	</form>
</div>

<style>
	.rail {
		padding-bottom: 0.1rem;
		/* Above the title's link, which covers the whole tag. */
		position: relative;
		z-index: 1;
		margin-top: 0.5rem;
		padding-top: 0.35rem;
		border-top: 2px dashed var(--color-border);
	}

	form {
		margin: 0;
	}

	fieldset {
		border: none;
		padding: 0;
		margin: 0;
		min-width: 0;
	}

	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
	}

	li {
		position: relative;
		display: grid;
	}

	/* The rule between two steps: dashed ahead, solid where the search has been. */
	li + li::before {
		content: '';
		position: absolute;
		top: 1.05rem;
		right: 50%;
		width: 100%;
		border-top: 2px dashed var(--color-border);
	}

	li:is(.done, .current)::before {
		border-top-style: solid;
		border-top-color: var(--color-accent);
	}

	label {
		position: relative;
		z-index: 1;
		display: grid;
		justify-items: center;
		gap: 0.3rem;
		min-height: 2.75rem;
		padding: 0.55rem 0 0.2rem;
		cursor: pointer;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.7rem;
		letter-spacing: 0.06em;
		line-height: 1.1;
		text-transform: uppercase;
		text-align: center;
		color: var(--color-muted);
	}

	input[type='radio'] {
		appearance: none;
		width: 1rem;
		height: 1rem;
		margin: 0;
		padding: 0;
		border: 2px solid var(--color-keyline);
		border-radius: 50%;
		background: var(--color-surface);
		cursor: pointer;
	}

	li.done input {
		background: var(--color-accent);
		border-color: var(--color-accent);
	}

	input:checked {
		background: var(--color-accent);
		border-color: var(--color-accent);
		box-shadow:
			inset 0 0 0 2px var(--color-surface),
			0 0 0 3px color-mix(in srgb, var(--color-accent) 30%, transparent);
	}

	input:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 3px;
	}

	li:is(.done, .current) label {
		color: var(--color-accent);
	}

	.ended ol {
		opacity: 0.45;
	}

	.viewing {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem;
		margin-top: 0.4rem;
		padding: 0.6rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.viewing label {
		flex: 1 1 12rem;
		display: grid;
		justify-items: stretch;
		gap: 0.25rem;
		font-family: var(--font-body);
		font-weight: 400;
		font-size: 0.9rem;
		letter-spacing: 0;
		text-transform: none;
		text-align: left;
		color: var(--color-text);
		padding: 0;
	}

	.viewing button {
		min-height: 2.75rem;
	}
</style>
