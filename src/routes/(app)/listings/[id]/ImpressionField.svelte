<script lang="ts">
	// "Berätta hur det var" (issue #196; spec 7.3, 7.15): the member says or
	// types what they thought, and AI tidies it into a note and suggested values
	// for the rating card this sits in. The note is saved here, through the
	// page's own note action; the values are filled into the card's form, where
	// the member changes or leaves them out before saving. Without AI the text
	// can be saved as it is. The text stays on this device until it is saved, so
	// a phone that reloads the page loses nothing.
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { isStandalone } from '#lib/install/state.svelte.ts';
	import { isAppleMobile } from '#lib/device.ts';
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
	import { addNote, noteChanges } from '#lib/listings/note-changes.ts';
	import { parseNoteForm } from '#lib/listings/status.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		Dictation,
		speechRecognition,
		type DictationProblem
	} from '#lib/speech/dictation.svelte.ts';

	type Props = {
		listingId: string;
		userId: string;
		/** Without AI the text can only be saved as it is. */
		aiAvailable: boolean;
		open: boolean;
		/** How many suggested values wait in the rating form. */
		filledIn: number;
		/** The values read from the text, for the rating form; a new reading replaces the last. */
		onratings: (ratings: RatingSuggestion[]) => void;
	};

	let { listingId, userId, aiAvailable, open = $bindable(), filledIn, onratings }: Props = $props();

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

	let field = $state<HTMLTextAreaElement>();
	let result = $state<HTMLElement>();
	let savedLine = $state<HTMLElement>();

	const dictation = new Dictation((heard) => (text = addSpoken(text, heard)));

	const dictationText: Record<DictationProblem, () => string> = {
		blocked: () => m.impression_mic_blocked(),
		unsupported: () => m.impression_mic_unsupported(),
		failed: () => m.impression_mic_failed()
	};

	let restored = $state(false);
	onMount(() => {
		dictation.setup(
			speechRecognition(window, {
				ios: isAppleMobile(navigator.userAgent, navigator.maxTouchPoints),
				standalone: isStandalone()
			})
		);
		try {
			dropKeptImpressions(localStorage, 'old');
			const kept = parseKeptImpression(
				localStorage.getItem(keptImpressionKey(userId, listingId)),
				Date.now()
			);
			if (kept) {
				text = kept;
				open = true;
			}
		} catch {
			// Storage off (private mode): the field starts empty.
		}
		restored = true;
		return () => dictation.finish();
	});

	$effect(() => {
		const kept = text;
		if (!restored) return;
		try {
			const key = keptImpressionKey(userId, listingId);
			if (kept.trim()) localStorage.setItem(key, JSON.stringify({ at: Date.now(), text: kept }));
			else localStorage.removeItem(key);
		} catch {
			// Storage full or off: nothing is kept, the field still works.
		}
	});

	function talk() {
		if (dictation.listening) return dictation.stop();
		saved = false;
		dictation.start(getLocale() === 'en' ? 'en-US' : 'sv-SE');
	}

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
				noRatings = impression.ratings.length === 0;
				onratings(impression.ratings);
				await tick();
				result?.focus();
			} else {
				const code: unknown = answer.type === 'failure' ? answer.data?.impressionError : 'failed';
				problem = errorText(code);
				textInvalid = code === 'empty' || code === 'too_long';
			}
		};
	};

	/** Saves the tidied note, or the text as it is; a note that is not saved comes back. */
	const save: SubmitFunction = (input) => {
		dictation.finish();
		const before = { text, note };
		if (note === null) input.formData.set('body', text);
		const body = parseNoteForm(input.formData);
		if (!body) {
			problem = errorText('empty');
			textInvalid = true;
			return input.cancel();
		}
		const added = addNote(body, userId);
		return noteChanges.submit({
			key: listingId,
			change: () => (list) => added.apply(list),
			onstart: () => {
				text = '';
				note = null;
				noRatings = false;
				problem = null;
				textInvalid = false;
				saved = true;
				void tick().then(() => savedLine?.focus({ preventScroll: true }));
			},
			onsaved: (data) => (added.savedId = (data?.noteId as string | undefined) ?? null),
			onfailed: () => {
				saved = false;
				note = before.note;
				text = [before.text, text].filter(Boolean).join('\n\n');
			},
			failed: () => m.note_save_failed()
		})(input);
	};

	async function leaveOut() {
		note = null;
		await tick();
		field?.focus();
	}
</script>

<details class="impression" bind:open>
	<summary>{m.impression_title()}</summary>
	<div class="fields">
		<form
			method="POST"
			action={aiAvailable ? '?/impression' : '?/note'}
			use:enhance={aiAvailable ? read : save}
		>
			<label for="impression-text">{m.impression_label()}</label>
			<textarea
				id="impression-text"
				name={aiAvailable ? 'impression' : 'body'}
				rows="4"
				maxlength={MAX_IMPRESSION_CHARS}
				aria-describedby={textInvalid ? 'impression-problem impression-help' : 'impression-help'}
				aria-invalid={textInvalid ? 'true' : undefined}
				readonly={reading}
				bind:value={text}
				bind:this={field}
				oninput={() => (saved = false)}></textarea>
			{#if dictation.interim}
				<p class="interim" aria-hidden="true">{dictation.interim}</p>
			{/if}
			<p class="muted small" id="impression-help">{m.impression_help()}</p>
			{#if dictation.available}
				<div class="talk">
					<button
						type="button"
						class="secondary"
						class:listening={dictation.listening}
						aria-describedby="impression-mic"
						disabled={reading}
						onclick={talk}
					>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							{#if dictation.listening}
								<path d="M4 4h8v8H4z" />
							{:else}
								<path
									d="M8 1a2.2 2.2 0 0 0-2.2 2.2v4a2.2 2.2 0 0 0 4.4 0v-4A2.2 2.2 0 0 0 8 1Zm-4.5 6a.7.7 0 0 1 1.4 0 3.1 3.1 0 0 0 6.2 0 .7.7 0 0 1 1.4 0 4.5 4.5 0 0 1-3.8 4.4v1.9h1.6a.7.7 0 0 1 0 1.4H5.7a.7.7 0 0 1 0-1.4h1.6v-1.9A4.5 4.5 0 0 1 3.5 7Z"
								/>
							{/if}
						</svg>
						{dictation.listening ? m.impression_mic_stop() : m.impression_mic_start()}
					</button>
					<p class="muted small" id="impression-mic">{m.impression_mic_privacy()}</p>
				</div>
			{/if}
			<p class="visually-hidden" role="status">
				{dictation.listening ? m.impression_listening() : reading ? m.impression_reading() : ''}
			</p>
			{#if dictation.problem}
				<p class="error small" role="alert">{dictationText[dictation.problem]()}</p>
			{/if}
			{#if aiAvailable}
				<p class="muted small">{m.impression_privacy()}</p>
				<button type="submit" class="secondary" aria-disabled={reading || undefined}>
					{reading ? m.impression_reading() : m.impression_tidy()}
				</button>
			{:else}
				<button type="submit" class="secondary">{m.impression_save_raw()}</button>
			{/if}
			{#if problem}<p class="error" id="impression-problem" role="alert">{problem}</p>{/if}
		</form>

		{#if aiAvailable && note === null && text.trim()}
			<form method="POST" action="?/note" use:enhance={save}>
				<button type="submit" class="link">{m.impression_save_raw()}</button>
			</form>
		{/if}

		{#if note !== null || noRatings || filledIn > 0}
			<section class="found" tabindex="-1" aria-labelledby="impression-result" bind:this={result}>
				<h4 id="impression-result">{m.impression_result()}</h4>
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
		{#if saved}
			<p class="success small" role="status" tabindex="-1" bind:this={savedLine}>
				{m.impression_note_saved()}
			</p>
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

	p,
	h4 {
		margin: 0;
	}

	h4 {
		font-size: 1rem;
	}

	textarea {
		width: 100%;
		resize: vertical;
	}

	textarea[readonly] {
		border-style: dashed;
		border-color: var(--color-keyline);
	}

	/* Words the browser may still change. */
	.interim {
		color: var(--color-muted);
		font-style: italic;
		overflow-wrap: anywhere;
	}

	.talk {
		display: grid;
		gap: 0.35rem;
	}

	button {
		justify-self: start;
		min-height: 2.75rem;
	}

	.talk button {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}

	.talk svg {
		width: 1.1rem;
		height: 1.1rem;
		fill: currentColor;
	}

	.talk button.listening {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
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

	.found:focus,
	.success:focus {
		outline: none;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 1rem;
	}

	/* The text is read and saved with scripts. */
	@media (scripting: none) {
		.impression {
			display: none;
		}
	}
</style>
