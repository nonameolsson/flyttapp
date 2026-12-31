<script lang="ts">
	// Every status a listing can be given from its key tag, as one form: a pick
	// saves at once, except a viewing, which asks for its time first, an offer,
	// which asks for the last day to answer, and saying no to an offer or signing
	// it, which show the landlord's rule first (spec 7.3).
	// Opened by "Change" on the tag (StatusNext.svelte).
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import type { OfferRules as Rules } from '#lib/landlord-notes.ts';
	import OfferRules from '#lib/listings/OfferRules.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { keyboardPick } from '#lib/listings/keyboard-pick.ts';
	import { earliestAnswerDay, formatShortDate, statusText } from '#lib/listings/labels.ts';
	import { changeStatus, type StatusTold } from '#lib/listings/listing-changes.ts';
	import {
		instantToLocal,
		parseStatusForm,
		STATUS_ENDINGS,
		STATUS_STEPS,
		stepIndex
	} from '#lib/listings/status.ts';
	import type { ListingStatusName } from '#lib/supabase/database.types.ts';

	type Props = {
		id: string;
		name: string;
		status: ListingStatusName;
		viewingAt: string | null;
		answerBy: string | null;
		/** The day of an earlier offer, filled in again when still to come. */
		lastAnswerBy?: string | null;
		/** The landlord's rules about an offer. */
		rules: Rules;
		/** The member has turned reminders off. */
		remindersOff?: boolean;
		timeZone: string;
		/** Let by queue time: "applied" is said as "registered". */
		byQueue?: boolean;
		/** Open with a viewing or an offer picked, waiting for its time or day. */
		pick?: ListingStatusName | null;
		ondone?: () => void;
		/** The page's own way to save, with its undo; else saved from here. */
		submit?: SubmitFunction;
		onchanged?: (told: StatusTold) => void;
		onfailed?: () => void;
	};

	let {
		id,
		name,
		status,
		viewingAt,
		answerBy,
		lastAnswerBy = null,
		rules,
		remindersOff = false,
		timeZone,
		byQueue = false,
		pick = null,
		ondone,
		submit,
		onchanged,
		onfailed
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	let picked = $state<ListingStatusName>(pick ?? status);
	let viewing = $derived(viewingAt ? instantToLocal(viewingAt, timeZone) : '');

	// The pick shows on the tag at once and the choices close; it is saved in
	// the background.
	const save: SubmitFunction = (input) =>
		changeStatus(
			{ id, name, status, viewingAt, answerBy },
			(form) => parseStatusForm(form, timeZone),
			{
				onstart: ondone,
				onchanged,
				onfailed
			}
		)(input);

	// A day that has passed is said so here, not in the browser's own bubble.
	let refused = $state('');
	let first = $derived(earliestAnswerDay(answerBy, timeZone));
	let day = $derived(
		answerBy ??
			(lastAnswerBy && lastAnswerBy >= earliestAnswerDay(null, timeZone) ? lastAnswerBy : '')
	);
	const send: SubmitFunction = (input) => {
		const field = input.formData.get('answer_by');
		const answer = typeof field === 'string' ? field : '';
		if (answer && answer < first) {
			refused = answer;
			return input.cancel();
		}
		return (submit ?? save)(input);
	};

	let form = $state<HTMLFormElement>();
	/** Reached with the arrow keys, and not saved until Enter or the next field. */
	let waits = $state(false);
	/** Saying no to an offer, or signing it where that costs something: said first. */
	const asksFirst = (value: string) =>
		status === 'offered' && (value === 'declined' || (value === 'signed' && !!rules.signing));
	let confirming = $derived(asksFirst(picked));
	/** A viewing needs its time and an offer may have a last day: each has a button. */
	let hasButton = $derived(picked === 'viewing_booked' || picked === 'offered' || confirming);
	let unsaved = $derived(hasButton && picked !== status);

	async function cancel() {
		picked = status;
		await tick();
		form?.querySelector<HTMLInputElement>('input[name="status"]:checked')?.focus();
	}
	function chosen() {
		if (!hasButton) form?.requestSubmit();
	}

	async function choose(event: Event & { currentTarget: HTMLInputElement }) {
		const { value, form } = event.currentTarget;
		if (value === 'viewing_booked' || value === 'offered' || asksFirst(value)) return;
		// After the time or day field has left the form, so it cannot stop the send.
		await tick();
		form?.requestSubmit();
	}
</script>

<form
	method="POST"
	action="?/status"
	class="status-choices"
	use:enhance={send}
	bind:this={form}
	novalidate
>
	<input type="hidden" name="id" value={id} />
	<fieldset class:unsaved {@attach keyboardPick(chosen, (is) => (waits = is))}>
		<legend class="visually-hidden">{m.status_current()}</legend>
		<div class="group">
			{#each STATUS_STEPS as step, i (step)}
				<label class="choice" class:done={i < stepIndex(status)}>
					<input type="radio" name="status" value={step} bind:group={picked} onchange={choose} />
					<span class="text">{statusText(step, byQueue)}</span>
				</label>
			{/each}
		</div>
		{#if picked === 'viewing_booked'}
			<div class="viewing">
				<label>
					{m.status_viewing_at()}
					<input type="datetime-local" name="viewing_at" value={viewing} />
				</label>
				<button type="submit">{m.status_viewing_save()}</button>
				{#if unsaved}<span class="small not-saved">{m.status_unsaved()}</span>{/if}
			</div>
		{:else if picked === 'offered'}
			<div class="viewing">
				<label>
					{m.status_answer_by()}
					<input
						type="date"
						name="answer_by"
						min={first}
						value={day}
						oninput={() => (refused = '')}
					/>
				</label>
				<button type="submit">{m.status_answer_by_save()}</button>
				{#if unsaved}<span class="small not-saved">{m.status_unsaved()}</span>{/if}
				{#if refused}
					<p class="error" role="alert">
						{answerBy
							? m.status_answer_by_refused({
									refused: formatShortDate(refused, timeZone),
									kept: formatShortDate(answerBy, timeZone)
								})
							: m.status_answer_by_refused_none({ refused: formatShortDate(refused, timeZone) })}
					</p>
				{/if}
				<p class="small muted hint">
					{#if remindersOff}
						{m.status_answer_by_off()}
						<a href={resolve('/(app)/settings')}>{m.status_answer_by_turn_on()}</a>
					{:else}
						{m.status_answer_by_hint()}
					{/if}
				</p>
			</div>
		{/if}
		<div class="group endings-group">
			<span class="group-label">{m.status_group_endings()}</span>
			{#each STATUS_ENDINGS as ending (ending)}
				<label class="choice ending">
					<input type="radio" name="status" value={ending} bind:group={picked} onchange={choose} />
					<span class="text">{statusText(ending, byQueue)}</span>
				</label>
			{/each}
		</div>
		{#if confirming}
			<div class="viewing">
				<div class="rule">
					<OfferRules {rules} only={picked === 'declined' ? 'refusal' : 'signing'} />
				</div>
				<button type="submit">
					{picked === 'declined' ? m.offer_decline_yes() : m.offer_sign_yes()}
				</button>
				<button type="button" class="link" onclick={cancel}>{m.offer_cancel()}</button>
				<span class="small not-saved">{m.status_unsaved()}</span>
			</div>
		{/if}
		<label class="choice remove">
			<input type="radio" name="status" value="new" bind:group={picked} onchange={choose} />
			<span class="text">
				<svg viewBox="0 0 12 16" aria-hidden="true">
					<path d="M1 1h10v14l-5-4-5 4z M1 1l10 14" />
				</svg>
				{m.status_remove()}
			</span>
		</label>
		<p class="small enter-saves" role="status">
			{#if waits && !hasButton}
				{m.status_enter_saves({
					status: (picked === 'new' ? m.status_remove() : statusText(picked, byQueue)).toLowerCase()
				})}
			{/if}
		</p>
	</fieldset>
</form>

<style>
	.status-choices {
		margin: 0;
	}

	fieldset {
		border: none;
		padding: 0;
		margin: 0;
		min-width: 0;
		display: grid;
		gap: 0.6rem;
	}

	.enter-saves {
		margin: 0;
	}

	.enter-saves:empty {
		display: none;
	}

	.group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.group-label {
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.choice {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.75rem;
		margin: 0;
		cursor: pointer;
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.85rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.choice input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	/* Small stamps on the tag; the picked one is stamped, rotated. */
	.choice .text {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.choice.done .text {
		color: var(--color-accent);
		border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
	}

	.choice input:checked ~ .text {
		color: var(--color-accent);
		border: 2px solid currentColor;
		transform: rotate(-3deg);
	}

	.choice.ending input:checked ~ .text {
		color: var(--color-error);
	}

	.choice.remove {
		justify-self: start;
	}

	.remove .text {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		border-style: dashed;
	}

	.remove svg {
		width: 0.6rem;
		height: 0.85rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linejoin: round;
	}

	.choice:has(input:focus-visible) .text {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.choice:hover .text {
			color: var(--color-text);
		}
	}

	/* What is picked and not yet saved is drawn as not yet stamped. */
	.unsaved .choice input:checked ~ .text {
		border-style: dashed;
	}

	/* A ruled part of the tag rather than a box inside it, so the date keeps its
	   width on the narrowest phones. */
	.viewing {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem;
		padding-top: 0.6rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.viewing label {
		flex: 1 1 12rem;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.25rem;
		font-size: 0.9rem;
	}

	.viewing input {
		min-width: 0;
		width: 100%;
	}

	.viewing .rule,
	.viewing .error,
	.hint {
		flex-basis: 100%;
		margin: 0;
	}

	.not-saved {
		align-self: center;
		color: var(--color-muted);
	}

	.viewing button {
		min-height: 2.75rem;
		/* A long word wraps rather than widening the tag at large text. */
		overflow-wrap: anywhere;
	}
</style>
