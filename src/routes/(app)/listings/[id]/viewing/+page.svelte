<script lang="ts">
	// The page for use during a viewing (issue #193, spec 7.15): the address,
	// the shared checklist, questions for the landlord and a note, with rows
	// large enough for one thumb. Saves by itself (viewing-sync.svelte.ts).
	import { flushSync, onMount, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatShortDateTime, formatWeekdayTime, listingName } from '#lib/listings/labels.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { externalMapUrl } from '#lib/map/pins.ts';
	import { markNotificationsRead } from '#lib/notifications/read.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		keptViewingKey,
		MAX_ANSWER_CHARS,
		MAX_ITEM_CHARS,
		MAX_NOTE_CHARS,
		sameItem,
		textProblem,
		viewingItems,
		type ViewingItem,
		type ViewingKind,
		type ViewingProblem
	} from '#lib/viewing.ts';
	import type { PageProps } from './$types';
	import { ViewingSync } from './viewing-sync.svelte.ts';

	let { data }: PageProps = $props();

	// No link leads from one viewing to another, so the page is about one listing.
	const sync = untrack(
		() =>
			new ViewingSync({
				url: resolve('/(app)/listings/[id]/viewing', { id: data.listing.id }),
				key: keptViewingKey(data.userId, data.listing.id),
				rows: data.rows
			})
	);
	onMount(sync.start);
	onMount(() => {
		// A reminder about the viewing can lead straight here.
		if (data.unreadNotifications > 0) void markNotificationsRead({ listingId: data.listing.id });
	});

	let items = $derived(viewingItems(sync.rows, data.flags, sync.pending));
	let sections = $derived(
		[
			{ kind: 'check' as const, title: m.viewing_checks(), add: m.viewing_add_check() },
			{ kind: 'question' as const, title: m.viewing_questions(), add: m.viewing_add_question() }
		].map((section) => {
			const own = items.filter((item) => item.kind === section.kind);
			return { ...section, items: own, done: own.filter((item) => item.done).length };
		})
	);
	let mapUrl = $derived(externalMapUrl(data.listing));
	let hasProblem = $derived(items.some((item) => item.problem));

	/** Answer fields opened by hand; one with an answer is always open. */
	let opened = $state<Record<string, boolean>>({});
	/** The text of the field being typed in, which a save must not tidy under the cursor. */
	let typing = $state<{ item: string; text: string } | null>(null);
	let adding = $state<Record<ViewingKind, string>>({ check: '', question: '' });
	let addProblem = $state<{ kind: ViewingKind; text: string } | null>(null);
	let noteProblem = $state<string | null>(null);

	let leaveBlocked = $state(false);
	/** The bar covers the bottom of the page: a focused field must stop above it. */
	let barHeight = $state(0);
	$effect(() => {
		// On the page itself, which scrolls: a text field's cursor is scrolled into
		// view by this and not by the field's own scroll-margin.
		const page = document.documentElement;
		page.style.scrollPaddingBottom = `calc(${barHeight}px + 0.75rem)`;
		return () => page.style.removeProperty('scroll-padding-bottom');
	});

	/** What waits, for the bar and for a screen reader. */
	let waiting = $derived(
		sync.failed && sync.count > 0
			? sync.count === 1
				? m.viewing_waiting_one()
				: m.viewing_waiting({ count: sync.count })
			: null
	);
	let trouble = $derived(leaveBlocked ? 'leave' : waiting ? 'waiting' : null);

	// Saving is shown but not read out: every tick and pause in typing would
	// talk over the member. What is read out is that saving stopped working, that
	// it works again, and that a note they chose to save was saved. A refused
	// text has its own alert.
	let announced = $state('');
	let lastTrouble: typeof trouble = null;
	$effect(() => {
		const now = trouble;
		untrack(() => {
			if (now === 'leave') announced = m.viewing_offline_leave();
			else if (now === 'waiting') announced = waiting ?? '';
			else if (lastTrouble) announced = sync.count === 0 ? m.viewing_all_saved() : '';
			lastTrouble = now;
		});
	});
	$effect(() => {
		if (sync.savedNotes.length > 0) announced = m.viewing_all_saved();
	});

	const problemText: Record<ViewingProblem, () => string> = {
		invalid: () => m.viewing_invalid(),
		personnummer: () => m.viewing_personnummer()
	};

	const list = $state<Record<ViewingKind, HTMLUListElement | undefined>>({
		check: undefined,
		question: undefined
	});

	function openAnswer(item: ViewingItem, li: HTMLElement | null) {
		// At once, within the tap: iOS opens the keyboard only then.
		flushSync(() => (opened[item.item] = true));
		li?.querySelector('textarea')?.focus();
	}

	function add(event: SubmitEvent, kind: ViewingKind) {
		event.preventDefault();
		const text = adding[kind].trim();
		if (!text) return;
		const problem = textProblem(text, MAX_ITEM_CHARS);
		const same = sameItem(items, text);
		if (problem || same) {
			addProblem = { kind, text: problem ? problemText[problem]() : m.viewing_exists() };
			return;
		}
		addProblem = null;
		sync.add(kind, text);
		adding[kind] = '';
	}

	function saveNote(event: SubmitEvent) {
		event.preventDefault();
		const body = sync.pending.draft.trim();
		if (!body) return;
		const problem = textProblem(body, MAX_NOTE_CHARS);
		noteProblem = problem ? problemText[problem]() : null;
		if (!problem) sync.addNote(body);
	}

	function remove(item: ViewingItem) {
		sync.remove(item.kind, item.item);
		// The row and its button are gone: focus stays in the list.
		list[item.kind]?.focus();
	}

	// Without a connection another page would replace this one with "offline".
	beforeNavigate((navigation) => {
		if (navigation.willUnload || navigator.onLine) return;
		navigation.cancel();
		leaveBlocked = true;
	});
</script>

<svelte:head>
	<title>{m.viewing_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<svelte:window ononline={() => (leaveBlocked = false)} />

<div class="viewing-page">
	<header>
		<p class="back">
			<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.listing.id })}>
				← {m.viewing_back()}
			</a>
		</p>
		<h1>{listingName(data.listing)}</h1>
		<p class="when">
			{#if data.viewingAt}
				<span class="carbon">{formatWeekdayTime(data.viewingAt, data.timeZone)}</span>
			{:else}
				<span class="badge muted">{m.viewing_none_booked()}</span>
			{/if}
		</p>
		{#if mapUrl}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
			<a class="button secondary" href={mapUrl} target="_blank" rel="noopener noreferrer">
				{m.listing_map_open()} ↗
			</a>
		{/if}
		{#if Object.keys(data.members).length > 1}
			<p class="shared small muted">{m.viewing_shared()}</p>
		{/if}
	</header>

	{#each sections as section (section.kind)}
		<section aria-labelledby="viewing-{section.kind}">
			<div class="section-head">
				<h2 id="viewing-{section.kind}">{section.title}</h2>
				{#if section.items.length > 0}
					<p class="carbon">
						<span aria-hidden="true">
							{m.viewing_progress({ done: section.done, total: section.items.length })}
						</span>
						<span class="visually-hidden">
							{m.viewing_progress_label({ done: section.done, total: section.items.length })}
						</span>
					</p>
				{/if}
			</div>
			<div class="sheet">
				{#if section.items.length === 0}
					<p class="muted none">{m.viewing_questions_empty()}</p>
				{/if}
				<ul bind:this={list[section.kind]} tabindex="-1">
					{#each section.items as item, i (item.item)}
						{@const problemId = `viewing-${section.kind}-${i}-problem`}
						{@const open = Boolean(item.answer || opened[item.item] || typing?.item === item.item)}
						<li>
							<div class="line">
								<label class="tick">
									<input
										type="checkbox"
										checked={item.done}
										onchange={(event) =>
											sync.tick(item.kind, item.item, event.currentTarget.checked)}
									/>
									<span>
										<!-- What a member wrote, or an older summary's question, can be in
										     the other language. -->
										<span lang={item.own ? textLanguage(item.text, getLocale()) : undefined}>
											{item.text}
										</span>
										{#if item.quote}
											<q class="muted small" lang={textLanguage(item.quote, data.listingLanguage)}>
												{item.quote}
											</q>
										{/if}
									</span>
								</label>
								{#if !open}
									<button
										type="button"
										class="secondary"
										aria-label={m.viewing_write_for({ item: item.text })}
										onclick={(event) => openAnswer(item, event.currentTarget.closest('li'))}
									>
										{m.viewing_write()}
									</button>
								{/if}
							</div>
							{#if open}
								<textarea
									rows="1"
									aria-label={m.viewing_answer({ item: item.text })}
									aria-invalid={item.problem ? 'true' : undefined}
									aria-describedby={item.problem ? problemId : undefined}
									maxlength={MAX_ANSWER_CHARS}
									value={typing?.item === item.item ? typing.text : item.answer}
									onfocus={() => (typing = { item: item.item, text: item.answer })}
									oninput={(event) => {
										typing = { item: item.item, text: event.currentTarget.value };
										sync.answer(item.kind, item.item, event.currentTarget.value);
									}}
									onblur={() => {
										typing = null;
										if (item.unsaved) sync.send();
									}}></textarea>
							{/if}
							{#if item.problem}
								<p id={problemId} class="error small" role="alert">{problemText[item.problem]()}</p>
							{/if}
							{#if item.unsaved || (item.updatedAt && (item.done || item.answer)) || item.own}
								<p class="meta small muted">
									{#if item.unsaved}
										<span class="badge muted">{m.viewing_not_saved()}</span>
									{:else if item.updatedAt && (item.done || item.answer)}
										{m.viewing_changed_by({
											who: (item.updatedBy && data.members[item.updatedBy]) || m.member_unknown(),
											time: formatShortDateTime(item.updatedAt, data.timeZone)
										})}
									{/if}
									{#if item.own}
										<button
											type="button"
											class="link"
											aria-label={m.viewing_remove_for({ item: item.text })}
											onclick={() => remove(item)}
										>
											{m.viewing_remove()}
										</button>
									{/if}
								</p>
							{/if}
						</li>
					{/each}
				</ul>
				<form class="add" onsubmit={(event) => add(event, section.kind)}>
					<label for="add-{section.kind}">{section.add}</label>
					<div class="add-line">
						<input
							id="add-{section.kind}"
							type="text"
							autocomplete="off"
							maxlength={MAX_ITEM_CHARS}
							aria-invalid={addProblem?.kind === section.kind ? 'true' : undefined}
							aria-describedby={addProblem?.kind === section.kind
								? `add-${section.kind}-problem`
								: undefined}
							bind:value={adding[section.kind]}
							oninput={() => {
								if (addProblem?.kind === section.kind) addProblem = null;
							}}
						/>
						<button type="submit" class="secondary">{m.viewing_add()}</button>
					</div>
					{#if addProblem?.kind === section.kind}
						<p id="add-{section.kind}-problem" class="error small" role="alert">
							{addProblem.text}
						</p>
					{/if}
				</form>
			</div>
		</section>
	{/each}

	<section aria-labelledby="viewing-note">
		<div class="section-head"><h2 id="viewing-note">{m.viewing_note()}</h2></div>
		<div class="sheet">
			{#if data.notes.length + sync.savedNotes.length + sync.pending.notes.length > 0}
				<ul class="saved-notes">
					{#each data.notes as note (note.id)}
						<li>
							{note.body}
							<span class="small muted">
								{m.viewing_changed_by({
									who: (note.author_id && data.members[note.author_id]) || m.member_unknown(),
									time: formatShortDateTime(note.created_at, data.timeZone)
								})}
							</span>
						</li>
					{/each}
					{#each sync.savedNotes as body, i (i)}<li>{body}</li>{/each}
					{#each sync.pending.notes as body, i (i)}
						<li>{body} <span class="badge muted">{m.viewing_not_saved()}</span></li>
					{/each}
				</ul>
			{/if}
			<form class="add" onsubmit={saveNote}>
				<textarea
					rows="3"
					aria-labelledby="viewing-note"
					aria-invalid={noteProblem ? 'true' : undefined}
					aria-describedby="viewing-note-hint{noteProblem ? ' viewing-note-problem' : ''}"
					maxlength={MAX_NOTE_CHARS}
					value={sync.pending.draft}
					oninput={(event) => {
						noteProblem = null;
						announced = '';
						sync.draft(event.currentTarget.value);
					}}></textarea>
				<p id="viewing-note-hint" class="small muted">{m.viewing_note_hint()}</p>
				<button type="submit" class="secondary">{m.viewing_note_add()}</button>
				{#if noteProblem}<p id="viewing-note-problem" class="error small" role="alert">
						{noteProblem}
					</p>{/if}
			</form>
		</div>
	</section>

	<!-- Always in reach: whether everything is saved, and the way on to the rating. -->
	<p class="visually-hidden" role="status">{announced}</p>
	<div class="done-bar" bind:offsetHeight={barHeight}>
		<p class="small" class:warning={trouble || hasProblem}>
			{#if leaveBlocked}
				{m.viewing_offline_leave()}
			{:else if hasProblem}
				{m.viewing_needs_fix()}
			{:else if waiting}
				{waiting}
				<button type="button" class="link tap" onclick={sync.send}>{m.viewing_retry()}</button>
			{:else if sync.count > 0}
				{m.viewing_saving()}
			{:else}
				{m.viewing_all_saved()}
			{/if}
		</p>
		<a class="button" href="{resolve('/(app)/listings/[id]', { id: data.listing.id })}#rating">
			{m.viewing_done()}
		</a>
	</div>
</div>

<style>
	.viewing-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
		overflow-wrap: break-word;
	}

	header > * {
		margin: 0;
	}

	h1 {
		margin: 0.75rem 0 0.15rem;
		overflow-wrap: anywhere;
	}

	header .button,
	header .shared {
		margin-top: 0.75rem;
	}

	.carbon {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	/* A whole date, unlike a figure, may break when the text is enlarged. */
	.when .carbon {
		white-space: normal;
	}

	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 0.4rem;
	}

	.section-head > * {
		margin: 0;
	}

	.sheet {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	ul:focus {
		outline: none;
	}

	li {
		margin: 0;
		padding: 0.25rem 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	/* The whole line ticks, tall enough for a thumb while walking around. */
	.line {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.tick {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
		min-height: 3.25rem;
		font-size: 1.05rem;
		cursor: pointer;
	}

	.tick input {
		flex: none;
		width: 1.6rem;
		height: 1.6rem;
		margin: 0;
		accent-color: var(--color-accent);
	}

	.tick span {
		min-width: 0;
	}

	.tick q {
		display: block;
		font-style: italic;
	}

	li textarea {
		width: 100%;
		margin: 0.25rem 0 0.35rem;
		field-sizing: content;
	}

	/* It grows with the text, so there is nothing to drag. */
	@supports (field-sizing: content) {
		li textarea {
			resize: none;
		}
	}

	li .error,
	.add .error {
		margin: 0 0 0.35rem;
	}

	.meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 0 0 0.25rem;
	}

	.meta .link {
		min-height: 2.75rem;
		margin-left: auto;
	}

	.none {
		margin: 0;
		padding: 0.75rem;
	}

	.add {
		display: grid;
		gap: 0.4rem;
		margin: 0;
		padding: 0.75rem;
	}

	.add p {
		margin: 0;
	}

	.add-line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.add-line input {
		flex: 1 1 8rem;
		min-width: 0;
		min-height: 2.75rem;
	}

	.saved-notes li {
		padding: 0.6rem 0.75rem;
		white-space: pre-line;
	}

	.saved-notes .muted {
		display: block;
	}

	.saved-notes .badge {
		display: inline-block;
	}

	.done-bar {
		position: sticky;
		bottom: 0;
		z-index: 10;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-inline: -0.75rem;
		padding: 0.6rem 0.75rem max(0.6rem, env(safe-area-inset-bottom));
		background: var(--color-surface);
		border-top: 1px solid var(--color-keyline);
	}

	.done-bar p {
		margin: 0;
		min-width: 0;
	}

	.done-bar .warning {
		flex: 1 0 100%;
	}

	.done-bar .button {
		margin-left: auto;
	}

	/* A low screen, or large text on a small phone: the list needs the room more. */
	@media (max-height: 24em) {
		.done-bar {
			position: static;
		}
	}

	/* Beside the page's own ground the bar keeps to the column. */
	@media (min-width: 48rem) {
		.done-bar {
			margin-inline: 0;
			border-inline: 1px solid var(--color-keyline);
		}
	}
</style>
