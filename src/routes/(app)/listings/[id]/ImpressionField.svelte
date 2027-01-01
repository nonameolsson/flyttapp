<script lang="ts">
	// "Berätta hur det var" (issue #196; spec 7.3, 7.15): the member says or
	// types what they thought, and AI tidies it into a note and suggested values
	// for the rating card this sits in. The note is saved here, through the
	// page's own note action; the values are filled into the card's form, where
	// the member changes or leaves them out before saving. Without AI the text
	// can be saved as it is. The text stays on this device until it is saved, so
	// a phone that reloads the page loses nothing.
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiButtonLabel from '#lib/ai-work/AiButtonLabel.svelte';
	import AiSlow from '#lib/ai-work/AiSlow.svelte';
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import {
		addSpoken,
		dropKeptImpressions,
		keptImpressionKey,
		MAX_IMPRESSION_CHARS,
		parseKeptImpression,
		type RatingSuggestion,
		type ReadImpression
	} from '#lib/listings/impression.ts';
	import { formatNumber } from '#lib/listings/labels.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { addNote, noteChanges } from '#lib/listings/note-changes.ts';
	import { parseNoteForm } from '#lib/listings/status.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Dictation } from '#lib/speech/dictation.svelte.ts';
	import MicButton from '#lib/speech/MicButton.svelte';

	type Props = {
		listingId: string;
		userId: string;
		/** Without AI the text can only be saved as it is. */
		aiAvailable: boolean;
		open: boolean;
		/** How many suggested values wait in the rating form. */
		filledIn: number;
		/**
		 * The values read from the text and the language it is in, for the rating
		 * form; a new reading replaces the last.
		 */
		onratings: (ratings: RatingSuggestion[], language: 'sv' | 'en') => void;
		/** The rating form holds something not saved yet. */
		ratingUnsaved: boolean;
		/** Goes on to the rating form. */
		onshowrating: () => void;
		/** For a page that must not reload through SvelteKit; see `Optimistic.submit()`. */
		reload?: (done: () => void) => void;
		/** The level of the result's heading: one below the card's. */
		headingLevel: number;
	};

	let {
		listingId,
		userId,
		aiAvailable,
		open = $bindable(),
		filledIn,
		onratings,
		ratingUnsaved,
		onshowrating,
		reload,
		headingLevel
	}: Props = $props();

	let text = $state('');
	/** The tidied note while it waits to be saved or left out. */
	let note = $state<string | null>(null);
	/** The last reading suggested no values. */
	let noRatings = $state(false);
	let reading = $state(false);
	let problem = $state<string | null>(null);
	/** The problem is with the text itself, not with reading it. */
	let textInvalid = $state(false);
	let saved = $state(false);
	/** The note left out just now, until it is brought back or replaced. */
	let leftOut = $state<string | null>(null);
	/** The text is read or saved, so it folds to a line and the result comes first. */
	let folded = $state(false);

	let field = $state<HTMLTextAreaElement>();
	let result = $state<HTMLElement>();
	let savedLine = $state<HTMLElement>();
	let leftOutLine = $state<HTMLElement>();

	const dictation = new Dictation((heard) => {
		text = addSpoken(text, heard);
		changed();
	});

	/** The text is another now, so what was said about the last one no longer holds. */
	function changed() {
		saved = false;
		if (textInvalid) problem = null;
		textInvalid = false;
	}

	/**
	 * The page's scripts run. Until then a sent form would load the page again
	 * and lose the text, so the button waits; the field can be written in.
	 */
	let ready = $state(false);
	onMount(() => {
		try {
			dropKeptImpressions(localStorage, 'old');
			const kept = parseKeptImpression(
				localStorage.getItem(keptImpressionKey(userId, listingId)),
				Date.now()
			);
			if (kept) {
				// Written before the scripts ran: after what was kept.
				text = [kept, text].filter((part) => part.trim()).join('\n\n');
				open = true;
			}
		} catch {
			// Storage off (private mode): the field starts empty.
		}
		ready = true;
	});

	$effect(() => {
		const kept = text;
		if (!ready) return;
		try {
			const key = keptImpressionKey(userId, listingId);
			if (kept.trim()) localStorage.setItem(key, JSON.stringify({ at: Date.now(), text: kept }));
			else localStorage.removeItem(key);
		} catch {
			// Storage full or off: nothing is kept, the field still works.
		}
	});

	function errorText(code: unknown): string {
		switch (code) {
			case 'empty':
				return m.impression_error_empty();
			case 'too_long':
				return m.impression_error_long({ max: formatNumber(MAX_IMPRESSION_CHARS) });
			case 'nothing':
				return m.impression_error_nothing();
			default:
				return m.impression_error_failed();
		}
	}

	const read: SubmitFunction = ({ formData, cancel }) => {
		if (reading) return cancel();
		dictation.finish();
		dictation.problem = null;
		// With the words that settled just now.
		formData.set('impression', text);
		reading = true;
		problem = null;
		textInvalid = false;
		saved = false;
		return async ({ result: answer }) => {
			reading = false;
			if (answer.type === 'success' && answer.data?.impression) {
				const impression = answer.data.impression as ReadImpression;
				note = impression.note || null;
				leftOut = null;
				folded = true;
				noRatings = impression.ratings.length === 0;
				onratings(impression.ratings, textLanguage(text, getLocale()));
				await tick();
				// Under the header, so the ratings below are in sight too.
				result?.focus({ preventScroll: true });
				result?.scrollIntoView({ block: 'start' });
			} else {
				const code: unknown = answer.type === 'failure' ? answer.data?.impressionError : 'failed';
				problem = errorText(code);
				textInvalid = code === 'empty' || code === 'too_long';
				if (textInvalid) void tick().then(() => field?.focus());
			}
		};
	};

	/** Saves the tidied note, or the text as it is; a note that is not saved comes back. */
	const save: SubmitFunction = (input) => {
		dictation.finish();
		const before = { text, note };
		if (note === null) input.formData.set('body', text);
		// The other member is not shown its words before they have rated (spec 7.15).
		input.formData.set('source', 'impression');
		const body = parseNoteForm(input.formData);
		if (!body) {
			problem = errorText('empty');
			textInvalid = true;
			void tick().then(() => field?.focus());
			return input.cancel();
		}
		const added = addNote(body, userId);
		return noteChanges.submit({
			// Its own key too, so a later note does not silence this one's failure.
			key: [listingId, added.id],
			reload,
			change: () => (list) => added.apply(list),
			onstart: () => {
				text = '';
				note = null;
				noRatings = false;
				problem = null;
				textInvalid = false;
				saved = true;
				leftOut = null;
				folded = true;
				void tick().then(() => savedLine?.focus({ preventScroll: true }));
			},
			onsaved: (data) => (added.savedId = (data?.noteId as string | undefined) ?? null),
			onfailed: () => {
				saved = false;
				note = before.note;
				text = [before.text, text].filter(Boolean).join('\n\n');
				folded = before.note !== null;
			},
			failed: () => m.note_save_failed()
		})(input);
	};

	async function leaveOut() {
		leftOut = note;
		note = null;
		await tick();
		leftOutLine?.focus();
	}

	async function takeBack() {
		note = leftOut;
		leftOut = null;
		await tick();
		result?.focus();
	}

	async function unfold() {
		folded = false;
		await tick();
		field?.focus();
	}
</script>

<details class="impression" bind:open>
	<summary>{m.impression_title()}</summary>
	<div class="fields">
		{#if folded}
			<p class="told">
				{#if text.trim()}
					<span class="muted small">{m.impression_told()}</span>
					<q class="small" lang={textLanguage(text, getLocale())}>{text}</q>
				{/if}
				<button type="button" class="link" id="impression-told" onclick={unfold}>
					{text.trim() ? m.impression_change() : m.impression_more()}
				</button>
			</p>
		{:else}
			<form
				method="POST"
				action={aiAvailable ? '?/impression' : '?/note'}
				use:enhance={aiAvailable ? read : save}
			>
				<label for="impression-text">{m.impression_label()}</label>
				<p class="muted small" id="impression-intro">
					{aiAvailable ? m.impression_intro() : m.impression_intro_raw()}
				</p>
				<textarea
					id="impression-text"
					name={aiAvailable ? 'impression' : 'body'}
					rows="4"
					maxlength={MAX_IMPRESSION_CHARS}
					aria-describedby="{textInvalid
						? 'impression-problem '
						: ''}impression-intro impression-help"
					aria-invalid={textInvalid ? 'true' : undefined}
					readonly={reading}
					bind:value={text}
					bind:this={field}
					oninput={() => {
						changed();
						dictation.problem = null;
					}}></textarea>
				<MicButton
					{dictation}
					helpId="impression-help"
					disabled={reading}
					{field}
					privacyId="impression-privacy"
				/>
				<p class="visually-hidden" role="status">{reading ? m.impression_reading() : ''}</p>
				{#if aiAvailable || dictation.available}
					<p class="muted small" id="impression-privacy">
						{!aiAvailable
							? m.speech_privacy_short()
							: dictation.available
								? m.impression_privacy_sound()
								: m.impression_privacy_text()}
					</p>
				{/if}
				{#if aiAvailable}
					<button
						type="submit"
						class="secondary"
						disabled={!ready}
						aria-disabled={reading || undefined}
					>
						<AiButtonLabel
							working={reading}
							idle={m.impression_tidy()}
							busy={m.impression_reading()}
						/>
					</button>
					<AiSlow working={reading} />
				{:else}
					<button type="submit" class="secondary" disabled={!ready}>
						{m.impression_save_raw()}
					</button>
				{/if}
				{#if problem}<p class="error" id="impression-problem" role="alert">{problem}</p>{/if}
			</form>

			{#if aiAvailable && note === null && text.trim()}
				<form method="POST" action="?/note" use:enhance={save}>
					<button type="submit" class="link">{m.impression_save_raw()}</button>
				</form>
			{/if}

			{#if dictation.available}<p class="muted small">{m.speech_privacy()}</p>{/if}
			{#if aiAvailable}<p class="muted small">{m.impression_privacy()}</p>{/if}
		{/if}

		{#if note !== null || ((noRatings || filledIn > 0) && !saved && leftOut === null)}
			<section class="found" tabindex="-1" aria-labelledby="impression-result" bind:this={result}>
				<svelte:element this={`h${headingLevel}`} class="result-title" id="impression-result">
					<AiMark />{m.impression_result()}
				</svelte:element>
				{#if note !== null}
					<form method="POST" action="?/note" use:enhance={save}>
						<label for="impression-note">{m.impression_note()}</label>
						<textarea
							id="impression-note"
							name="body"
							rows="5"
							maxlength="5000"
							required
							aria-describedby="impression-note-hint"
							bind:value={note}></textarea>
						<p class="muted small" id="impression-note-hint">{m.impression_note_hint()}</p>
						<div class="actions">
							<button type="submit" class="secondary">{m.impression_note_save()}</button>
							<button type="button" class="link" onclick={leaveOut}>
								{m.impression_note_leave()}
							</button>
						</div>
					</form>
				{/if}
				{#if noRatings || filledIn > 0}
					<p class="small">
						{filledIn === 0
							? m.impression_ratings_none()
							: filledIn === 1
								? m.impression_ratings_one()
								: m.impression_ratings_many({ count: filledIn })}
					</p>
				{/if}
			</section>
		{/if}
		{#if leftOut !== null}
			<div class="actions">
				<p class="small" role="status" tabindex="-1" bind:this={leftOutLine}>
					{m.impression_note_left()}
				</p>
				<button type="button" class="link" onclick={takeBack}>{m.feed_undo()}</button>
			</div>
		{/if}
		{#if saved}
			<div class="actions">
				<p class="success small" role="status" tabindex="-1" bind:this={savedLine}>
					{m.impression_note_saved()}
					{#if ratingUnsaved}<strong>{m.impression_rating_unsaved()}</strong>{/if}
				</p>
				{#if ratingUnsaved}
					<button type="button" class="link" onclick={onshowrating}>
						{m.impression_show_rating()}
					</button>
				{/if}
			</div>
		{/if}
	</div>
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
	}

	/* minmax(0, …): at large text the fields shrink instead of widening the page. */
	.fields,
	.found,
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		margin: 0;
	}

	.fields {
		gap: 0.75rem;
		padding-bottom: 1rem;
	}

	p {
		margin: 0;
	}

	/* The same whichever level the page needs. */
	.found .result-title {
		margin: 0;
		font-family: var(--font-body);
		font-size: 1rem;
		letter-spacing: normal;
		text-transform: none;
	}

	textarea {
		width: 100%;
		resize: vertical;
	}

	textarea[readonly] {
		border-style: dashed;
		border-color: var(--color-keyline);
	}

	button {
		justify-self: start;
		min-height: 2.75rem;
	}

	/* Busy, not disabled, so focus stays where it was. */
	button[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}

	.found {
		padding-top: 0.75rem;
		border-top: 2px dashed var(--color-keyline);
	}

	/* One line of it; "Change" opens the rest. */
	.told {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.told span,
	.told button {
		flex: none;
	}

	.told q {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Not done yet, so not in the colour of what is. */
	.success strong {
		color: var(--color-text);
	}

	.found:focus,
	.actions p:focus {
		outline: none;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem 1rem;
	}

	/* The text is read and saved with scripts. */
	@media (scripting: none) {
		.impression {
			display: none;
		}
	}
</style>
