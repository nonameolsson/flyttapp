<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import {
		closeMarkdown,
		MAX_QUESTION_CHARS,
		parseAnswer,
		type Inline
	} from '#lib/listings/ask.ts';
	import {
		answerSegments,
		type ActionCard as Action,
		type ActionProgress,
		type ActionUndo
	} from '#lib/listings/ask-actions.ts';
	import { answerListings, splitFollowUps } from '#lib/listings/ask-cards.ts';
	import { askSession } from '#lib/listings/ask-session.svelte.ts';
	import ActionCard from './ActionCard.svelte';
	import AnswerCards from './AnswerCards.svelte';
	import FollowUps from './FollowUps.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Kept in the browser's memory while the app is open; never saved (spec 7.17).
	const session = askSession(untrack(() => data.profile));
	const { chat } = session;

	let started = $derived(chat.messages.length > 0);
	let tooLong = $derived(session.question.length > MAX_QUESTION_CHARS);
	let busy = $derived(session.busy);
	let working = $derived(session.working);
	let online = $state(true);
	let input: HTMLTextAreaElement | undefined = $state();

	const examples = [
		() => m.ask_example_viewings(),
		() => m.ask_example_balcony(),
		() => m.ask_example_deadline(),
		() => m.ask_example_notes(),
		() => m.ask_example_action()
	];

	function ask(text: string) {
		const trimmed = text.trim();
		if (!trimmed || busy || trimmed.length > MAX_QUESTION_CHARS) return;
		void chat.sendMessage({ text: trimmed });
		session.question = '';
		following = true;
	}

	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		ask(session.question);
	}

	// Enter sends; Shift+Enter makes a new line.
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			ask(session.question);
		}
	}

	function clear() {
		session.clear();
		input?.focus();
	}

	function showQuestion() {
		const questions = section?.querySelectorAll('.question');
		questions?.[questions.length - 1]?.scrollIntoView({ block: 'start', behavior: 'instant' });
	}

	/** What follows an answered card only needs its end in view. */
	function showEnd() {
		const turns = section?.querySelectorAll('.answer, .action');
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		turns?.[turns.length - 1]?.scrollIntoView({
			block: 'nearest',
			behavior: still ? 'auto' : 'smooth'
		});
	}

	function retry() {
		following = chat.messages.at(-1)?.role === 'user';
		session.retry();
	}

	/** Where a card stands: only the last answer's cards can still be answered. */
	function progress(action: Action, last: boolean): ActionProgress {
		const attempt = session.attempts.get(action.toolCallId);
		if (attempt) return attempt;
		return action.state === 'waiting' && !last ? 'declined' : action.state;
	}

	// While an answer is written the page follows it, until the question reaches
	// the top of the screen or the member scrolls on their own.
	const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);
	let following = false;
	let wasBusy = false;
	let continued = false;
	$effect(() => {
		const last = chat.messages.at(-1);
		void [last && textOf(last).length, chat.status];
		const finished = wasBusy && !busy;
		if (busy && !wasBusy) continued = last?.role === 'assistant';
		wasBusy = busy;
		if (finished && continued) void tick().then(showEnd);
		if (!following) return;
		if (finished) following = false;
		void tick().then(showQuestion);
	});

	// Going back puts the page where it was; coming in any other way shows the
	// last question of a chat that is still here.
	afterNavigate(({ type }) => {
		if (started && type !== 'popstate') showQuestion();
	});

	// Ask, Stop, a follow-up or Try again goes away once pressed. Focus then
	// moves to the question asked, not to the top of the page; not to the text
	// box, which would open the keyboard over the answer on a phone.
	let section: HTMLElement | undefined = $state();
	let focused: EventTarget | null = null;
	$effect(() => {
		void [busy, chat.error, chat.messages.length];
		if (!(focused instanceof HTMLElement) || focused.isConnected) return;
		focused = null;
		if (document.activeElement !== document.body) return;
		const questions = section?.querySelectorAll<HTMLElement>('.question');
		questions?.[questions.length - 1]?.focus({ preventScroll: true });
	});

	/** An answer's words, without half-finished Markdown while it is written or when it was stopped. */
	function wordsOf(text: string): string {
		return closeMarkdown(splitFollowUps(text).answer);
	}

	function textOf(message: (typeof chat.messages)[number]): string {
		return message.parts
			.filter((part) => part.type === 'text')
			.map((part) => part.text)
			.join('');
	}

	// A change waits for the member's tap: the answer goes on after it.
	let waiting = $derived(session.actions.some((card) => card.state === 'waiting'));

	// What to ask next, from the end of the last answer once it is whole.
	let followUps = $derived.by(() => {
		const last = chat.messages.at(-1);
		if (chat.status !== 'ready' || last?.role !== 'assistant' || waiting) return [];
		// A stopped answer may end in half a question.
		if (last.parts.some((part) => part.type === 'text' && part.state === 'streaming')) return [];
		const end = answerSegments(last.parts).at(-1);
		return end?.kind === 'text' ? splitFollowUps(end.text).followUps : [];
	});

	// The last answer is still looking things up: no words yet.
	let looking = $derived.by(() => {
		const last = chat.messages.at(-1);
		if (last?.role !== 'assistant') return chat.status === 'submitted';
		return busy && !splitFollowUps(textOf(last)).answer && session.actions.length === 0;
	});
</script>

<svelte:document onfocusin={(event: FocusEvent) => (focused = event.target)} />
<svelte:window
	bind:online
	onwheel={() => (following = false)}
	ontouchmove={() => (following = false)}
	onkeydown={(event: KeyboardEvent) => {
		if (SCROLL_KEYS.has(event.key)) following = false;
	}}
/>

<svelte:head>
	<title>{m.ask_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet line(parts: Inline[])}
	{#each parts as part, i (i)}
		{#if part.kind === 'link'}
			<a href={resolve('/(app)/listings/[id]', { id: part.id })}>{part.text}</a>
		{:else if part.kind === 'strong'}
			<strong>{part.text}</strong>
		{:else}
			{part.text}
		{/if}
	{/each}
{/snippet}

<p class="back"><a href={resolve('/(app)')}>{m.ask_back()}</a></p>
<h1>{m.ask_title()}</h1>
<p class="muted intro">{m.ask_intro()}</p>

{#if !data.available}
	<p class="fetching" role="status">{m.ask_unavailable()}</p>
{:else}
	<section bind:this={section} class="chat" aria-live="polite" aria-busy={busy}>
		{#each chat.messages as message, index (message.id)}
			{#if message.role === 'user'}
				<div class="turn question" tabindex="-1">
					<span class="who">{m.ask_you()}</span>
					<p>{textOf(message)}</p>
				</div>
			{:else}
				{@const last = index === chat.messages.length - 1}
				{#each answerSegments(message.parts) as segment, k (k)}
					{#if segment.kind === 'action'}
						<ActionCard
							action={segment.card}
							progress={progress(segment.card, last)}
							disabled={busy || working}
							onapprove={() => session.save(segment.card)}
							ondecline={() => session.settle(segment.card, 'declined')}
							onundo={(undo: ActionUndo) => session.takeBack(segment.card, undo)}
						/>
					{:else if wordsOf(segment.text)}
						<div class="turn answer card">
							<span class="who">{m.ask_answer()}</span>
							{#each parseAnswer(wordsOf(segment.text)) as block, i (i)}
								{#if block.kind === 'list'}
									<ul>
										{#each block.items as item, j (j)}
											<li>{@render line(item)}</li>
										{/each}
									</ul>
								{:else}
									<p>
										{#each block.lines as parts, j (j)}
											{#if j > 0}<br />{/if}{@render line(parts)}
										{/each}
									</p>
								{/if}
							{/each}
						</div>
					{/if}
				{/each}
				{#if last && followUps.length > 0}
					<div aria-live="off"><FollowUps questions={followUps} onask={ask} /></div>
				{/if}
				<!-- Once the answer is whole, so the cards never move under a finger. -->
				{#if !last || (!busy && !waiting)}
					<AnswerCards
						listings={answerListings(chat.messages, index)}
						bind:all={
							() => session.expanded.has(message.id), () => session.expanded.add(message.id)
						}
					/>
				{/if}
			{/if}
		{/each}

		{#if looking}
			<p class="looking muted" role="status">{m.ask_looking()}</p>
		{/if}

		{#if chat.error}
			<div class="warning" role="alert">
				<p>{online ? m.ask_failed() : m.ask_offline()}</p>
				<button type="button" class="secondary" disabled={working} onclick={retry}>
					{m.ask_retry()}
				</button>
			</div>
		{/if}
	</section>

	{#if !started}
		<div class="examples">
			<p class="box-label">{m.ask_examples()}</p>
			<ul>
				{#each examples as example, i (i)}
					<li>
						<button type="button" class="secondary example" onclick={() => ask(example())}>
							{example()}
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<form class="ask" class:docked={started} {onsubmit}>
		<label>
			<span class:visually-hidden={started}>{m.ask_label()}</span>
			<textarea
				bind:this={input}
				bind:value={session.question}
				{onkeydown}
				rows={started ? 1 : 2}
				placeholder={started ? m.ask_follow_ups() : m.ask_placeholder()}
				aria-invalid={tooLong}
				aria-describedby={tooLong ? 'ask-too-long' : undefined}></textarea>
		</label>
		{#if tooLong}
			<p class="error" id="ask-too-long">{m.ask_too_long({ max: MAX_QUESTION_CHARS })}</p>
		{/if}
		<div class="actions">
			{#if busy}
				<button type="button" class="secondary" onclick={() => chat.stop()}>{m.ask_stop()}</button>
			{:else}
				<button type="submit" disabled={!session.question.trim() || tooLong}>{m.ask_send()}</button>
			{/if}
		</div>
	</form>

	{#if started}
		<button type="button" class="link clear" onclick={clear}>{m.ask_clear()}</button>
	{/if}

	<p class="muted small about">{m.ask_about()} {m.ask_not_saved()}</p>
{/if}

<style>
	.back {
		margin: 0;
	}

	/* As tall as a button for a thumb, where a line of text alone is not. */
	.back a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.intro,
	.about {
		max-width: 40rem;
	}

	.chat {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.turn {
		display: grid;
		gap: 0.25rem;
		max-width: 40rem;
		margin: 0;
	}

	.turn p {
		margin: 0;
	}

	.turn ul {
		margin: 0;
	}

	.answer {
		gap: 0.5rem;
	}

	.question {
		justify-self: end;
		text-align: right;
	}

	.question p {
		white-space: pre-line;
		font-weight: 700;
	}

	.who {
		font-family: var(--font-label);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-muted);
	}

	.looking {
		margin: 0;
	}

	.examples ul {
		list-style: none;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.25rem 0 1rem;
	}

	.examples li {
		margin: 0;
	}

	.example {
		text-transform: none;
		letter-spacing: 0;
		font-family: var(--font-body);
		font-weight: 400;
		text-align: left;
	}

	.ask {
		max-width: 40rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem;
	}

	/* Once the chat has started: one row that stays at the bottom of the screen,
	   so the next question never waits below a long answer. */
	.docked {
		position: sticky;
		bottom: max(0.5rem, env(safe-area-inset-bottom));
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.5rem;
		padding: 0.5rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.docked label {
		flex: 1;
		min-width: 0;
		margin: 0;
	}

	.docked textarea {
		display: block;
		min-height: 2.75rem;
		max-height: 8rem;
		margin: 0;
		field-sizing: content;
		resize: none;
	}

	.docked .error {
		order: -1;
		flex-basis: 100%;
		margin: 0;
	}

	/* What gets focus or is scrolled to stays clear of the row above. */
	.chat :global(:is(a, button, .answer, .action)) {
		scroll-margin-bottom: 6rem;
	}

	.clear {
		min-height: 2.75rem;
	}

	.warning p {
		margin: 0 0 0.5rem;
	}
</style>
