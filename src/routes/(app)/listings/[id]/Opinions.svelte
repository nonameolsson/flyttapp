<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { giveOpinion, opinionChanges, takeQuestionBack } from '#lib/listings/opinion-changes.ts';
	import {
		answerText,
		MAX_OPINION_WORDS,
		OPINION_ANSWERS,
		opinionText,
		parseOpinionForm,
		questionText,
		type Standing
	} from '#lib/listings/opinions.ts';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { OpinionStage } from '#lib/supabase/database.types.ts';

	/**
	 * What the two members think of a home (spec 7.3): the other one's question
	 * with its three answers, or where they both stand in one line. An answer
	 * changes nothing else about the home.
	 */
	type Props = {
		listingId: string;
		stage: OpinionStage;
		standing: Standing;
		/** Where they stand (`standingText()`). */
		line: string;
		me: string;
		other: { id: string; name: string };
		/** Asks once more, after a day without an answer. */
		again: SubmitFunction;
		/** The question is taken back, or was after all not: this section may be gone by then. */
		ontakenback: (done: boolean) => void;
		/** What the slip says when a change is not saved. */
		failed: () => () => string;
	};
	let { listingId, stage, standing, line, me, other, again, ontakenback, failed }: Props = $props();

	const id = $props.id();
	let changing = $state(false);
	let words = $state('');
	let section = $state<HTMLElement>();
	let form = $state<HTMLFormElement>();
	let answering = $derived(standing.asked || changing);
	let question = $derived(questionText(stage));
	/** Their answer stands above the buttons: it is no secret, unlike a rating. */
	let theirs = $derived(
		standing.other?.answer ? opinionText(stage, standing.other.answer, other.name) : ''
	);
	let quotes = $derived(
		[
			{ who: m.opinion_you(), words: standing.mine?.words },
			{ who: other.name, words: standing.other?.words }
		].filter((quote): quote is { who: string; words: string } => Boolean(quote.words))
	);

	async function change() {
		if (sameTap()) return;
		words = standing.mine?.words ?? '';
		changing = true;
		await tick();
		section?.querySelector('h2')?.focus({ preventScroll: true });
		section?.scrollIntoView({ block: 'nearest' });
	}

	function stopChanging() {
		changing = false;
		void refocus(() => section?.querySelector('button'));
	}

	const answer: SubmitFunction = (input) => {
		const given = parseOpinionForm(input.formData);
		if (sameTap()) return input.cancel();
		const typed = words;
		const submit = opinionChanges.submit({
			key: listingId,
			change: () => given && giveOpinion(listingId, me, given),
			onstart: () => {
				if (given) changing = false;
			},
			onfailed: () => {
				// What was written comes back to be sent again or corrected.
				words = typed;
				changing = true;
			},
			failed: given ? failed() : m.queue_error_personnummer
		})(input);
		void refocus(() => section?.querySelector('button'));
		return submit;
	};

	const takeBack: SubmitFunction = (input) => {
		if (sameTap()) return input.cancel();
		return opinionChanges.submit({
			key: listingId,
			change: () => takeQuestionBack(listingId, other.id, stage),
			onstart: () => ontakenback(true),
			onfailed: () => ontakenback(false),
			failed: failed(),
			retry: true
		})(input);
	};

	/** Enter in the field keeps the answer as it is; without one, a button must be picked. */
	function onEnter(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.isComposing) return;
		event.preventDefault();
		const save = form?.querySelector<HTMLButtonElement>('.save-words');
		if (save) form?.requestSubmit(save);
	}
</script>

<section class="opinions" id="question" bind:this={section} aria-label={m.opinion_title()}>
	{#if answering}
		<p class="box-label">
			{standing.asked ? m.opinion_wonders({ name: other.name }) : m.opinion_title()}
		</p>
		<h2 tabindex="-1">{question}</h2>
		{#if theirs}<p>{theirs}</p>{/if}
		{#if standing.other?.words}
			<p>{m.opinion_words_of({ who: other.name, words: standing.other.words })}</p>
		{/if}
		<form method="POST" action="?/opinion" bind:this={form} use:enhance={answer}>
			<input type="hidden" name="stage" value={stage} />
			<div class="answers">
				{#each OPINION_ANSWERS as value (value)}
					<button
						type="submit"
						class="secondary"
						name="answer"
						{value}
						aria-pressed={standing.mine?.answer ? standing.mine.answer === value : undefined}
					>
						{answerText(stage, value)}
					</button>
				{/each}
			</div>
			{#if stage === 'go_on'}
				<p class="muted small">{m.opinion_not_rating({ name: other.name })}</p>
			{/if}
			<label for="{id}-words">{m.opinion_words_label()}</label>
			<input
				id="{id}-words"
				name="words"
				maxlength={MAX_OPINION_WORDS}
				autocomplete="off"
				bind:value={words}
				onkeydown={onEnter}
			/>
			{#if changing}
				<div class="actions">
					{#if standing.mine?.answer}
						<button
							type="submit"
							class="link save-words"
							name="answer"
							value={standing.mine.answer}
						>
							{m.opinion_words_save()}
						</button>
					{/if}
					<button type="button" class="link" onclick={stopChanging}>{m.offer_cancel()}</button>
				</div>
			{/if}
		</form>
	{:else}
		<p class="box-label">{m.opinion_title()}</p>
		<p class="line">{line}</p>
		{#each quotes as quote (quote.who)}<p>{m.opinion_words_of(quote)}</p>{/each}
		<div class="actions">
			<button type="button" class="link" onclick={() => void change()}>
				{standing.mine?.answer ? m.opinion_change() : m.opinion_say()}
			</button>
			{#if standing.waiting}
				{#if standing.askAgain}
					<form method="POST" action="?/ask" use:enhance={again}>
						<input type="hidden" name="stage" value={stage} />
						<button type="submit" class="link">{m.opinion_ask_again()}</button>
					</form>
				{/if}
				<form method="POST" action="?/takeBack" use:enhance={takeBack}>
					<input type="hidden" name="stage" value={stage} />
					<button type="submit" class="link">{m.opinion_take_back()}</button>
				</form>
			{/if}
		</div>
	{/if}
	<p class="visually-hidden" role="status">{answering ? '' : line}</p>
</section>

<style>
	.opinions {
		margin-top: 0.75rem;
		padding: 0.75rem 1rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		scroll-margin-top: calc(var(--app-tabs-height) + 1rem);
		scroll-margin-bottom: calc(var(--dock, 0px) + 0.75rem);
	}

	.opinions p,
	.opinions h2 {
		margin: 0 0 0.35rem;
		overflow-wrap: anywhere;
	}

	.line {
		font-weight: 700;
	}

	form {
		margin: 0;
	}

	.answers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-block: 0.5rem;
	}

	.answers button {
		flex: 1 1 auto;
		min-height: 2.75rem;
		padding-inline: 0.5rem;
	}

	.answers button[aria-pressed='true'] {
		background: var(--color-accent);
		color: var(--color-accent-text);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	.actions button {
		min-height: 2.75rem;
	}
</style>
