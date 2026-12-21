<script lang="ts">
	import { tick } from 'svelte';
	import { Chat } from '@ai-sdk/svelte';
	import { DefaultChatTransport } from 'ai/ui';
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_QUESTION_CHARS, parseAnswer, type Inline } from '#lib/listings/ask.ts';
	import {
		actionCards,
		answerSegments,
		endsWithAnsweredAction,
		parseOutcome,
		settleAction,
		type ActionCard as Action,
		type ActionOutcome,
		type ActionProgress,
		type ActionUndo,
		type ChangeRequest
	} from '#lib/listings/ask-actions.ts';
	import ActionCard from './ActionCard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// The chat lives only on this page: nothing is saved (issue #23).
	const chat = new Chat({
		transport: new DefaultChatTransport({ api: resolve('/(app)/listings/ask') })
	});

	let question = $state('');
	let tooLong = $derived(question.length > MAX_QUESTION_CHARS);
	let busy = $derived(chat.status === 'submitted' || chat.status === 'streaming');
	// The last answer's suggested changes. Asking something else instead of
	// answering them leaves them undone.
	let actions = $derived.by(() => {
		const last = chat.messages.at(-1);
		return last?.role === 'assistant' ? actionCards(last.parts) : [];
	});
	// Each change being saved or undone, and those that did not get through, by
	// tool call; what came of the rest is in the chat itself.
	const attempts = new SvelteMap<string, ActionProgress>();
	let working = $derived(
		[...attempts.values()].some((attempt) => attempt === 'saving' || attempt === 'undoing')
	);
	let online = $state(true);
	let input: HTMLTextAreaElement | undefined = $state();

	/** A change that has not been answered by then counts as lost. */
	const CHANGE_TIMEOUT_MS = 15_000;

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
		question = '';
	}

	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		ask(question);
	}

	// Enter sends; Shift+Enter makes a new line.
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			ask(question);
		}
	}

	/**
	 * Puts the member's answer to a card in the chat. Once the last answer's
	 * cards all have one, the model goes on from there; the changes themselves
	 * are saved by then, whatever happens to its words.
	 */
	function settle(action: Action, outcome: ActionOutcome | 'declined') {
		chat.messages = settleAction(chat.messages, action.toolCallId, outcome);
		const isLast = actions.some((card) => card.toolCallId === action.toolCallId);
		if (isLast && !busy && endsWithAnsweredAction(chat.messages)) void chat.sendMessage();
	}

	/** Sends a change to save or undo: what came of it, or why nothing did. */
	async function sendChange(change: ChangeRequest): Promise<ActionOutcome | 'refused' | 'lost'> {
		try {
			const response = await fetch(resolve('/(app)/listings/ask/changes'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(change),
				// Goes through even when the member leaves right after the tap.
				keepalive: true,
				signal: AbortSignal.timeout(CHANGE_TIMEOUT_MS)
			});
			if (!response.ok) return response.status === 409 ? 'refused' : 'lost';
			return parseOutcome(await response.json()) ?? 'lost';
		} catch {
			return 'lost';
		}
	}

	/** Saves an approved change at once. Trying again is safe: the server saves it once. */
	async function save(action: Action) {
		attempts.set(action.toolCallId, 'saving');
		const outcome = await sendChange({ name: action.change.name, input: action.input });
		if (typeof outcome === 'string') {
			attempts.set(action.toolCallId, 'unsaved');
			return;
		}
		attempts.delete(action.toolCallId);
		settle(action, outcome);
	}

	async function takeBack(action: Action, undo: ActionUndo) {
		attempts.set(action.toolCallId, 'undoing');
		const outcome = await sendChange({ name: action.change.name, input: action.input, undo });
		if (typeof outcome === 'string') {
			attempts.set(action.toolCallId, outcome === 'refused' ? 'changed_since' : 'not_undone');
			return;
		}
		attempts.delete(action.toolCallId);
		chat.messages = settleAction(chat.messages, action.toolCallId, outcome);
	}

	/** Goes on after an answered card instead of asking again, so nothing is suggested twice. */
	function retry() {
		if (endsWithAnsweredAction(chat.messages)) void chat.sendMessage();
		else void chat.regenerate();
	}

	/** Where a card stands: only the last answer's cards can still be answered. */
	function progress(action: Action, last: boolean): ActionProgress {
		const attempt = attempts.get(action.toolCallId);
		if (attempt) return attempt;
		return action.state === 'waiting' && !last ? 'declined' : action.state;
	}

	function clear() {
		void chat.stop();
		chat.messages = [];
		chat.clearError();
		input?.focus();
	}

	// A new answer that ends below the screen is brought up from its question,
	// so a card waiting for a tap is not missed; what follows an answered card
	// only needs its end in view.
	let turns: HTMLElement | undefined = $state();
	let answering = false;
	let continued = false;
	$effect(() => {
		if (busy) {
			if (!answering) continued = chat.messages.at(-1)?.role === 'assistant';
			answering = true;
		} else if (answering) {
			answering = false;
			void showAnswer(continued);
		}
	});

	async function showAnswer(isContinued: boolean) {
		await tick();
		const end = turns?.lastElementChild;
		if (!end || end.getBoundingClientRect().bottom <= window.innerHeight) return;
		const start = isContinued ? end : [...(turns?.querySelectorAll('.question') ?? [])].at(-1);
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		start?.scrollIntoView({
			block: isContinued ? 'nearest' : 'start',
			behavior: still ? 'auto' : 'smooth'
		});
	}

	function textOf(message: (typeof chat.messages)[number]): string {
		return message.parts
			.filter((part) => part.type === 'text')
			.map((part) => part.text)
			.join('');
	}

	// The last answer is still looking things up: no words yet.
	let looking = $derived.by(() => {
		const last = chat.messages.at(-1);
		if (last?.role !== 'assistant') return chat.status === 'submitted';
		return busy && !textOf(last).trim() && actions.length === 0;
	});
</script>

<svelte:window bind:online />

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
	<section class="chat" bind:this={turns} aria-live="polite" aria-busy={busy}>
		{#each chat.messages as message, index (message.id)}
			{#if message.role === 'user'}
				<div class="turn question">
					<span class="who">{m.ask_you()}</span>
					<p>{textOf(message)}</p>
				</div>
			{:else}
				{#each answerSegments(message.parts) as segment, k (k)}
					{#if segment.kind === 'action'}
						<ActionCard
							action={segment.card}
							progress={progress(segment.card, index === chat.messages.length - 1)}
							disabled={busy || working}
							onapprove={() => save(segment.card)}
							ondecline={() => settle(segment.card, 'declined')}
							onundo={(undo: ActionUndo) => takeBack(segment.card, undo)}
						/>
					{:else}
						<div class="turn answer card">
							<span class="who">{m.ask_answer()}</span>
							{#each parseAnswer(segment.text) as block, i (i)}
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

	{#if chat.messages.length === 0}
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

	<form class="ask" {onsubmit}>
		<label>
			{m.ask_label()}
			<textarea
				bind:this={input}
				bind:value={question}
				{onkeydown}
				rows="2"
				placeholder={m.ask_placeholder()}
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
				<button type="submit" disabled={!question.trim() || tooLong}>
					{m.ask_send()}
				</button>
			{/if}
			{#if chat.messages.length > 0}
				<button type="button" class="link clear" onclick={clear}>{m.ask_clear()}</button>
			{/if}
		</div>
	</form>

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

	.clear {
		min-height: 2.75rem;
	}

	.intro,
	.about {
		max-width: 40rem;
	}

	.chat {
		display: grid;
		gap: 0.75rem;
		max-width: 40rem;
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

	.warning p {
		margin: 0 0 0.5rem;
	}
</style>
