<script lang="ts">
	// The page for use during a viewing (issue #193, spec 7.15): the address,
	// the shared checklist, questions for the landlord and a note, with rows
	// large enough for one thumb. Saves by itself (viewing-sync.svelte.ts).
	import { flushSync, onDestroy, onMount, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		formatShortDate,
		formatShortDateTime,
		formatTime,
		formatWeekdayTime,
		listingName
	} from '#lib/listings/labels.ts';
	import { addSpoken } from '#lib/listings/impression.ts';
	import { textLanguage } from '#lib/listings/language.ts';
	import { externalMapUrl } from '#lib/map/pins.ts';
	import { markNotificationsOpened } from '#lib/notifications/read.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Dictation } from '#lib/speech/dictation.svelte.ts';
	import MicButton from '#lib/speech/MicButton.svelte';
	import {
		keptViewingKey,
		MAX_ANSWER_CHARS,
		MAX_ITEM_CHARS,
		MAX_NOTE_CHARS,
		VIEWING_MARKS,
		itemLabel,
		markLabel,
		sameItem,
		textProblem,
		viewingItems,
		type ViewingItem,
		type ViewingKind,
		type ViewingNote,
		type ViewingProblem
	} from '#lib/viewing.ts';
	import { MAX_PHOTOS, type GridPhoto, type ViewingPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import type { PageProps } from './$types';
	import { ViewingSync } from './viewing-sync.svelte.ts';

	let { data }: PageProps = $props();

	// No link leads from one viewing to another, so the page is about one listing.
	const sync = untrack(
		() =>
			new ViewingSync({
				url: resolve('/(app)/listings/[id]/viewing', { id: data.listing.id }),
				key: keptViewingKey(data.userId, data.listing.id),
				rows: data.rows,
				notes: data.notes,
				photos: data.photos
			})
	);
	const photoUrl = (photo: string) =>
		resolve('/(app)/listings/[id]/photos/[photo]', { id: data.listing.id, photo });
	const photos = untrack(
		() =>
			new PhotoQueue<ViewingPhoto>({
				userId: data.userId,
				listingId: data.listing.id,
				url: photoUrl,
				onsaved: (photo) => sync.photoSaved(photo)
			})
	);
	onMount(sync.start);
	onMount(photos.start);
	onMount(() => {
		// A reminder about the viewing can lead straight here.
		void markNotificationsOpened({ listingId: data.listing.id });
	});

	let noteField = $state<HTMLTextAreaElement>();
	let items = $derived(viewingItems(sync.rows, data.flags, sync.pending));
	let sections = $derived(
		[
			{
				kind: 'check' as const,
				title: m.viewing_checks(),
				short: m.viewing_checks(),
				add: m.viewing_add_check()
			},
			{
				kind: 'question' as const,
				title: m.viewing_questions(),
				short: m.viewing_questions_short(),
				add: m.viewing_add_question()
			}
		].map((section) => {
			const own = items.filter((item) => item.kind === section.kind);
			return { ...section, items: own, done: own.filter((item) => item.done).length };
		})
	);
	// What was there when the page opened is folded; what either member adds shows.
	const before = untrack(() => new Set(data.notes.map((note) => note.id)));
	let newNotes = $derived(sync.notes.filter((note) => !before.has(note.id)).toReversed());
	let earlierNotes = $derived(sync.notes.filter((note) => before.has(note.id)).toReversed());
	let mapUrl = $derived(externalMapUrl(data.listing));
	let hasProblem = $derived(items.some((item) => item.problem || item.theirs));

	/** Answer fields opened by hand; one with an answer is always open. */
	let opened = $state<Record<string, boolean>>({});
	/** The text of the field being typed in, which a save must not tidy under the cursor. */
	let typing = $state<{ item: string; text: string } | null>(null);
	let adding = $state<Record<ViewingKind, string>>({ check: '', question: '' });
	let addProblem = $state<{ kind: ViewingKind; text: string } | null>(null);
	let noteProblem = $state<string | null>(null);

	let leaveBlocked = $state<'offline' | 'refused' | null>(null);
	// The message is about the last try to leave: it goes with the next thing done.
	$effect(() => {
		void sync.edits;
		leaveBlocked = null;
		photoProblem = null;
	});
	/** The bar covers the bottom of the page: a focused field must stop above it. */
	let barHeight = $state(0);
	$effect(() => {
		// On the page itself, which scrolls: a text field's cursor is scrolled into
		// view by this and not by the field's own scroll-margin.
		const page = document.documentElement;
		page.style.scrollPaddingBottom = `calc(${barHeight}px + 0.75rem)`;
		return () => page.style.removeProperty('scroll-padding-bottom');
	});

	let unsaved = $derived(sync.count + photos.count);
	/** What waits, for the bar and for a screen reader. */
	let waiting = $derived.by(() => {
		if (!(sync.failed && sync.count > 0) && !(photos.failed && photos.count > 0)) return null;
		const what = [
			...(photos.count > 0 ? [photoCount(photos.count)] : []),
			...(sync.count > 0
				? [sync.count === 1 ? m.viewing_change_one() : m.viewing_changes({ count: sync.count })]
				: [])
		];
		return m.viewing_waiting({ what: new Intl.ListFormat(getLocale()).format(what) });
	});
	/** Whether the phone can be put away yet: how far the photos have come. */
	let sending = $derived.by(() => {
		if (photos.count === 0) return m.viewing_saving();
		if (photos.full) return m.viewing_photo_waiting();
		const total = photos.sent + photos.count;
		return total === 1
			? m.viewing_photo_sending_one()
			: m.viewing_photo_sending({ n: photos.sent + 1, total });
	});
	let trouble = $derived(leaveBlocked ?? (waiting ? 'waiting' : null));

	// Saving is shown but not read out: every tick and pause in typing would
	// talk over the member. What is read out is that saving stopped working, that
	// it works again, and that a note they chose to save was saved. A refused
	// text has its own alert.
	let announced = $state('');
	let lastTrouble: typeof trouble = null;
	$effect(() => {
		const now = trouble;
		untrack(() => {
			if (now === 'offline') announced = m.viewing_offline_leave();
			else if (now === 'refused') announced = m.viewing_leave_refused();
			else if (now === 'waiting') announced = waiting ?? '';
			else if (lastTrouble) announced = unsaved === 0 ? m.viewing_all_saved() : '';
			lastTrouble = now;
		});
	});
	$effect(() => {
		if (sync.savedNotes > 0) announced = m.viewing_all_saved();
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

	function retry() {
		sync.send();
		photos.send();
	}

	/** The note can be spoken (issue #196); the words land in the same draft as typed ones. */
	const dictation = new Dictation((heard) => {
		noteProblem = null;
		sync.draft(addSpoken(sync.pending.draft, heard));
	});

	function saveNote() {
		dictation.finish();
		const problem = sync.saveDraft();
		noteProblem = problem ? problemText[problem]() : null;
	}

	const photoCount = (count: number) =>
		count === 1 ? m.viewing_count_photos_one() : m.viewing_count_photos({ count });
	/** What a photo shows comes first: that is what tells it from the others. */
	const caption = (item: string | null, rest: string) =>
		item ? `${itemLabel(item)} · ${rest}` : rest;

	/** On the server first, then what this phone still has to send. */
	let shownPhotos = $derived.by<GridPhoto[]>(() => {
		const badge =
			photos.failed || photos.full ? m.viewing_not_saved() : m.viewing_photo_on_its_way();
		return [
			...sync.photos.map(({ id, item, uploaded_by, created_at }) => ({
				id,
				item,
				src: photos.local[id]?.photo ?? photoUrl(id),
				small: photos.local[id]?.small ?? `${photoUrl(id)}?size=small`,
				caption: caption(
					item,
					m.viewing_changed_by({
						who: memberName(uploaded_by),
						time: formatShortDateTime(created_at, data.timeZone)
					})
				)
			})),
			...photos.waiting
				.filter(({ id }) => !sync.photos.some((photo) => photo.id === id))
				.map(({ id, item }) => ({
					id,
					item,
					src: photos.local[id].photo,
					small: photos.local[id].small,
					caption: caption(item, badge),
					badge
				}))
		].filter(({ id }) => !photos.hidden.includes(id));
	});
	let photoProblem = $state<string | null>(null);
	let camera = $state<HTMLInputElement>();
	let library = $state<HTMLInputElement>();
	let photoHeading = $state<HTMLElement>();
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	const openPhoto = (id: string, opener: HTMLElement) => stage?.open(id, opener);

	/** How many more the listing takes. */
	let room = $derived(MAX_PHOTOS - shownPhotos.length - photos.preparing);
	/** Close enough to the limit to choose what else is worth a photo. */
	const NEAR_FULL = 5;
	const noRoom = () => m.viewing_photo_no_room({ max: MAX_PHOTOS });
	let photoItem: string | null = null;

	/** Opens the camera for a check, or for the home; only within a tap. */
	function takePhoto(item: string | null, input = camera) {
		if (room <= 0) {
			photoProblem = announced = noRoom();
			return;
		}
		photoItem = item;
		input?.click();
	}

	async function addPhotos(input: HTMLInputElement) {
		const chosen = [...(input.files ?? [])];
		// Emptied, so the same photo can be chosen again.
		input.value = '';
		photoProblem = null;
		if (chosen.length === 0) return;
		leaveBlocked = null;
		// A photo just removed makes room on the server too.
		settleRemoved();
		const files = chosen.slice(0, Math.max(0, room));
		const leftOut = chosen.length - files.length;
		announced = m.viewing_photo_preparing();
		const unreadable = await photos.add(files, photoItem);
		if (unreadable > 0) photoProblem = m.viewing_photo_unreadable();
		else if (leftOut > 0)
			photoProblem = m.viewing_photo_left_out({ count: photoCount(leftOut), max: MAX_PHOTOS });
		const count = files.length - unreadable;
		const total = shownPhotos.length;
		announced = [
			count === 0
				? ''
				: count === 1
					? m.viewing_photo_added({ total })
					: m.viewing_photos_added({ count, total }),
			photoProblem ?? ''
		]
			.join(' ')
			.trim();
	}

	/** On the server too, now that it can no longer be undone. */
	async function removePhoto(id: string) {
		if (await photos.remove(id)) sync.photoRemoved(id);
		else photoStayed = true;
		photos.restore(id);
	}

	/** What was just removed, an item or a photo's id, with its undo. */
	let removed = $state.raw<ViewingItem | string | null>(null);
	let removedPhoto = $derived(typeof removed === 'string' ? removed : null);
	let removedHeld = $state(false);
	/** A photo's removal did not reach the server, so it is back. */
	let photoStayed = $state(false);
	$effect(() => {
		if (!removed || removedHeld) return;
		const timer = setTimeout(settleRemoved, 10_000);
		return () => clearTimeout(timer);
	});
	// A photo cannot be put back once it is gone from the server, so it is
	// removed there only when the undo has passed or the member goes on.
	function settleRemoved() {
		const last = removed;
		removed = null;
		if (typeof last === 'string') void removePhoto(last);
	}
	onDestroy(settleRemoved);

	function justRemoved(what: ViewingItem | string) {
		settleRemoved();
		photoStayed = false;
		removed = what;
		removedHeld = false;
	}

	function remove(item: ViewingItem) {
		sync.remove(item.kind, item.item);
		justRemoved(item);
		// The row and its button are gone: focus stays in the list.
		list[item.kind]?.focus();
	}

	function hidePhoto(id: string) {
		photos.hide(id);
		justRemoved(id);
		photoProblem = null;
	}

	function undoRemove() {
		const last = removed;
		removed = null;
		if (typeof last === 'string') photos.restore(last);
		else if (last) {
			sync.restore(last);
			list[last.kind]?.focus();
		}
	}

	/** The same from the slip, which goes away with its button. */
	function undoFromSlip() {
		const id = removedPhoto;
		undoRemove();
		if (id === null) return;
		flushSync();
		const tile = page?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
		(tile ?? photoHeading)?.focus({ preventScroll: true });
	}

	function jump(section: string) {
		const heading = document.getElementById(`viewing-${section}`);
		heading?.scrollIntoView({ block: 'start' });
		heading?.focus({ preventScroll: true });
	}

	function memberName(id: string | null): string {
		return (id && data.members[id]) || m.member_unknown();
	}

	/** Short enough for the space every row keeps for it, so nothing moves when it appears. */
	function changed(item: ViewingItem): string {
		if (!item.updatedAt) return '';
		const day = (value: string | number) =>
			new Date(value).toLocaleDateString('en-CA', { timeZone: data.timeZone });
		const time =
			day(item.updatedAt) === day(Date.now())
				? formatTime(item.updatedAt, data.timeZone)
				: formatShortDate(item.updatedAt, data.timeZone);
		return m.viewing_changed_by({ who: memberName(item.updatedBy), time });
	}

	// What was noted here is told to the other member as one, once the member
	// has left (spec 7.4). Left open, the hourly run tells it after ten quiet minutes.
	let tellOnLeave = () => {};
	onMount(() => {
		const url = location.pathname;
		tellOnLeave = () => {
			if (newNotes.length + sync.pending.notes.length === 0) return;
			void fetch(url, { method: 'PUT', keepalive: true }).catch(() => {});
		};
		return () => tellOnLeave();
	});

	let other = $derived(
		Object.entries(data.members).find(([id]) => id !== data.userId)?.[1] ?? null
	);

	beforeNavigate((navigation) => {
		if (navigation.willUnload) return;
		// Without a connection another page would replace this one with "offline".
		if (!navigator.onLine) {
			navigation.cancel();
			leaveBlocked = 'offline';
			return;
		}
		// What cannot be saved is lost with the page: say so once, at the field.
		if (leaveBlocked !== 'refused' && refused()) {
			navigation.cancel();
			leaveBlocked = 'refused';
			page?.querySelector<HTMLElement>('textarea[aria-invalid]')?.focus();
		}
	});

	function refused(): boolean {
		return hasProblem || textProblem(sync.pending.draft, MAX_NOTE_CHARS) !== null;
	}

	let page = $state<HTMLElement>();
	let leaving = $state(false);
	let listingUrl = $derived(resolve('/(app)/listings/[id]', { id: data.listing.id }));

	/** Waits a moment for what is on its way, so the rating page has it too. */
	async function finish(event: MouseEvent) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (leaving) return event.preventDefault();
		saveNote();
		const removing = removedPhoto !== null;
		settleRemoved();
		if (!navigator.onLine || refused() || (unsaved === 0 && !removing)) return;
		event.preventDefault();
		leaving = true;
		await Promise.race([
			Promise.all([sync.settled(), photos.settled()]),
			new Promise((done) => setTimeout(done, 3000))
		]);
		leaving = false;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a hash
		await goto(`${listingUrl}#rating`);
	}
</script>

<svelte:head>
	<title>{m.viewing_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- Closed within the undo's time: the member did remove it. -->
<svelte:window
	ononline={() => (leaveBlocked = null)}
	onpagehide={() => {
		settleRemoved();
		tellOnLeave();
	}}
/>

{#snippet status(item: ViewingItem)}
	<span class="state small muted">
		{#if item.unsaved}
			<span class="badge muted">{m.viewing_not_saved()}</span>
		{:else if item.done || item.answer}
			{changed(item)}
		{/if}
	</span>
{/snippet}

{#snippet label(item: ViewingItem)}
	<span>
		<!-- What a member wrote, or an older summary's question, can be in the other language. -->
		<span lang={item.own ? textLanguage(item.text, getLocale()) : undefined}>{item.text}</span>
		{#if item.quote}
			<q class="muted small" lang={textLanguage(item.quote, data.listingLanguage)}>{item.quote}</q>
		{/if}
	</span>
{/snippet}

{#snippet noteLine(note: ViewingNote)}
	<li>
		{note.body}
		<span class="small muted">
			{m.viewing_changed_by({
				who: memberName(note.author_id),
				time: formatShortDateTime(note.created_at, data.timeZone)
			})}
		</span>
	</li>
{/snippet}

{#snippet removeButton(item: ViewingItem)}
	<button
		type="button"
		class="link remove"
		aria-label={m.viewing_remove_for({ item: item.text })}
		onclick={() => remove(item)}
	>
		{m.viewing_remove()}
	</button>
{/snippet}

<!-- No preloading: data read as a finger lands is older than what the tap saves. -->
<div class="viewing-page" data-sveltekit-preload-data="false" bind:this={page}>
	<header>
		<div class="top">
			<a class="tap back" href={listingUrl}>← {m.viewing_back()}</a>
			{#if mapUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
				<a class="tap" href={mapUrl} target="_blank" rel="noopener noreferrer">
					{m.viewing_map()} ↗
				</a>
			{/if}
		</div>
		<h1>{listingName(data.listing)}</h1>
		<p class="when">
			{#if data.viewingAt}
				<span class="carbon">
					{data.viewingToday
						? m.viewing_today({ time: formatTime(data.viewingAt, data.timeZone) })
						: formatWeekdayTime(data.viewingAt, data.timeZone)}
				</span>
			{:else}
				<span class="badge muted">{m.viewing_none_booked()}</span>
			{/if}
		</p>
	</header>

	<!-- The landlord is there only for a while: their questions are one tap away. -->
	<nav class="jump" aria-label={m.viewing_jump()}>
		{#each sections as section (section.kind)}
			<button type="button" class="secondary" onclick={() => jump(section.kind)}>
				{section.short}
				{#if section.items.length > 0}
					<span class="carbon" aria-hidden="true">{section.done}/{section.items.length}</span>
					<span class="visually-hidden">
						{m.viewing_progress_label({ done: section.done, total: section.items.length })}
					</span>
				{/if}
			</button>
		{/each}
		<button type="button" class="secondary" onclick={() => jump('photos')}>
			{m.viewing_photos()}
			{#if shownPhotos.length > 0}
				<span class="carbon">{shownPhotos.length}</span>
			{/if}
		</button>
		<button type="button" class="secondary" onclick={() => jump('note')}>{m.viewing_note()}</button>
	</nav>

	{#each sections as section (section.kind)}
		<section aria-labelledby="viewing-{section.kind}">
			<div class="section-head">
				<h2 id="viewing-{section.kind}" tabindex="-1">{section.title}</h2>
			</div>
			<div class="sheet">
				{#if section.items.length === 0}
					<p class="muted none">{m.viewing_questions_empty()}</p>
				{/if}
				<ul bind:this={list[section.kind]} tabindex="-1">
					{#each section.items as item, i (item.item)}
						{@const check = item.kind === 'check'}
						{@const problemId = `viewing-${section.kind}-${i}-problem`}
						{@const own = shownPhotos.filter((photo) => photo.item === item.item)}
						{@const open = Boolean(item.answer || opened[item.item] || typing?.item === item.item)}
						<li>
							{#if check}
								<div class="line">{@render label(item)}{@render status(item)}</div>
							{:else}
								<label class="line tick">
									<input
										type="checkbox"
										checked={item.done}
										onchange={(event) =>
											sync.tick(item.kind, item.item, event.currentTarget.checked)}
									/>
									{@render label(item)}
								</label>
							{/if}
							<div class="controls" class:under-text={!check}>
								{#if check}
									<div class="marks" role="group" aria-label={item.text}>
										{#each VIEWING_MARKS as mark (mark)}
											<button
												type="button"
												class="secondary"
												aria-pressed={item.mark === mark}
												onclick={() =>
													sync.mark(item.kind, item.item, item.mark === mark ? null : mark)}
											>
												{markLabel[mark]()}
											</button>
										{/each}
									</div>
								{/if}
								{#if !open}
									<button
										type="button"
										class="link"
										aria-label={check
											? m.viewing_note_for({ item: item.text })
											: m.viewing_write_for({ item: item.text })}
										onclick={(event) => openAnswer(item, event.currentTarget.closest('li'))}
									>
										{check ? m.viewing_write() : m.viewing_reply()}
									</button>
								{/if}
								{#if check}
									<button
										type="button"
										class="link"
										aria-label={m.viewing_photo_for({ item: item.text })}
										aria-disabled={room <= 0}
										onclick={() => takePhoto(item.item)}
									>
										{m.viewing_photo_short()}
									</button>
								{/if}
								{#if !check}
									{@render status(item)}
									{#if item.own}{@render removeButton(item)}{/if}
								{/if}
							</div>
							{#if open}
								<textarea
									rows="1"
									aria-label={check
										? m.viewing_note_on({ item: item.text })
										: m.viewing_answer({ item: item.text })}
									aria-invalid={item.problem || item.theirs ? 'true' : undefined}
									aria-describedby={item.problem || item.theirs ? problemId : undefined}
									maxlength={MAX_ANSWER_CHARS}
									value={typing?.item === item.item ? typing.text : item.answer}
									onfocus={() => {
										typing = { item: item.item, text: item.answer };
										sync.see(item.item, item.answer);
									}}
									oninput={(event) => {
										typing = { item: item.item, text: event.currentTarget.value };
										sync.answer(item.kind, item.item, event.currentTarget.value);
									}}
									onblur={() => {
										typing = null;
										if (item.unsaved) sync.send();
									}}></textarea>
							{/if}
							{#if check && own.length > 0}
								<PhotoGrid photos={own} all={shownPhotos} layout="strip" onopen={openPhoto} />
							{/if}
							{#if item.theirs}
								<!-- Both wrote at once: neither text goes without a member saying so. -->
								<div class="warning theirs">
									<p id={problemId} class="small" role="alert">
										{m.viewing_other_answer({ who: memberName(item.theirs.by) })}
										<span class="other">{item.theirs.answer}</span>
									</p>
									<button
										type="button"
										class="secondary"
										onclick={() => sync.settleAnswer(item.kind, item.item, 'both')}
									>
										{m.viewing_keep_both()}
									</button>
									<button
										type="button"
										class="link"
										onclick={() => sync.settleAnswer(item.kind, item.item, 'mine')}
									>
										{m.viewing_keep_mine()}
									</button>
								</div>
							{:else if item.problem}
								<p id={problemId} class="error small" role="alert">{problemText[item.problem]()}</p>
							{/if}
							{#if check && item.own}{@render removeButton(item)}{/if}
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

	<section aria-labelledby="viewing-photos">
		<div class="section-head">
			<h2 id="viewing-photos" tabindex="-1" bind:this={photoHeading}>{m.viewing_photos()}</h2>
		</div>
		<div class="sheet photos">
			<div class="take">
				<button
					type="button"
					class="secondary"
					aria-disabled={room <= 0}
					onclick={() => takePhoto(null)}
				>
					{m.viewing_photo_take()}
				</button>
				<button
					type="button"
					class="secondary"
					aria-disabled={room <= 0}
					onclick={() => takePhoto(null, library)}
				>
					{m.viewing_photo_choose()}
				</button>
				<input
					type="file"
					accept="image/*"
					capture="environment"
					hidden
					bind:this={camera}
					onchange={(event) => addPhotos(event.currentTarget)}
				/>
				<input
					type="file"
					accept="image/*"
					multiple
					hidden
					bind:this={library}
					onchange={(event) => addPhotos(event.currentTarget)}
				/>
			</div>
			<p class="small muted">{m.viewing_photo_hint()}</p>
			<!-- Not while a removal can be undone: it makes the room once that has passed. -->
			{#if photos.full && !removedPhoto}
				<p class="error small" role="alert">{m.viewing_photo_full({ max: MAX_PHOTOS })}</p>
			{:else if room <= NEAR_FULL}
				<p class="small">
					<span class="carbon">
						{m.viewing_photo_room({ count: MAX_PHOTOS - room, max: MAX_PHOTOS })}
					</span>
					{#if room <= 0}{noRoom()}{/if}
				</p>
			{/if}
			<PhotoGrid photos={shownPhotos} latest onopen={openPhoto} />
			<PhotoStage
				bind:this={stage}
				photos={shownPhotos}
				title={listingName(data.listing)}
				onremove={hidePhoto}
				removed={removedPhoto}
				onundo={undoRemove}
				onempty={() => photoHeading?.focus({ preventScroll: true })}
			/>
		</div>
	</section>

	<section aria-labelledby="viewing-note">
		<div class="section-head"><h2 id="viewing-note" tabindex="-1">{m.viewing_note()}</h2></div>
		<div class="sheet">
			<form
				class="add"
				onsubmit={(event) => {
					event.preventDefault();
					saveNote();
				}}
			>
				<textarea
					rows="3"
					bind:this={noteField}
					aria-labelledby="viewing-note"
					aria-invalid={noteProblem ? 'true' : undefined}
					aria-describedby="viewing-note-hint viewing-note-speech{noteProblem
						? ' viewing-note-problem'
						: ''}"
					maxlength={MAX_NOTE_CHARS}
					value={sync.pending.draft}
					oninput={(event) => {
						noteProblem = null;
						announced = '';
						dictation.problem = null;
						sync.draft(event.currentTarget.value);
					}}
					onblur={() => {
						// Not when the phone locks or another app opens: the member may go on writing.
						if (document.hasFocus() && !dictation.listening) saveNote();
					}}></textarea>
				<p id="viewing-note-hint" class="small muted">{m.viewing_note_hint()}</p>
				<MicButton {dictation} helpId="viewing-note-speech" field={noteField} />
				<button type="submit" class="secondary">{m.viewing_note_add()}</button>
				{#if other}<p class="small muted">{m.notes_told({ name: other })}</p>{/if}
				{#if noteProblem}
					<p id="viewing-note-problem" class="error small" role="alert">{noteProblem}</p>
				{/if}
			</form>
			{#if newNotes.length + sync.pending.notes.length > 0}
				<ul class="saved-notes">
					{#each sync.pending.notes as body, i (i)}
						<li>{body} <span class="badge muted">{m.viewing_not_saved()}</span></li>
					{/each}
					{#each newNotes as note (note.id)}{@render noteLine(note)}{/each}
				</ul>
			{/if}
			{#if earlierNotes.length > 0}
				<details class="earlier">
					<summary>{m.viewing_earlier_notes({ count: earlierNotes.length })}</summary>
					<ul class="saved-notes">
						{#each earlierNotes as note (note.id)}{@render noteLine(note)}{/each}
					</ul>
				</details>
			{/if}
		</div>
		{#if Object.keys(data.members).length > 1}
			<p class="shared small muted">{m.viewing_shared()}</p>
		{/if}
	</section>

	<!-- Always in reach: whether everything is saved, and the way on to the rating. -->
	<p class="visually-hidden" role="status">{announced}</p>
	<div class="done-bar" bind:offsetHeight={barHeight}>
		<p class="small" class:warning={trouble || hasProblem || photoProblem}>
			{#if leaveBlocked}
				{leaveBlocked === 'offline' ? m.viewing_offline_leave() : m.viewing_leave_refused()}
			{:else if photoProblem}
				{photoProblem}
			{:else if hasProblem}
				{m.viewing_needs_fix()}
			{:else if waiting}
				{waiting}
				<button type="button" class="link tap" onclick={retry}>{m.viewing_retry()}</button>
			{:else if unsaved > 0}
				{sending}
			{:else if sync.pending.draft.trim()}
				{m.viewing_note_open()}
			{:else}
				{m.viewing_all_saved()}
			{/if}
		</p>
		<!-- Photos and checks take turns: the camera is wherever the member is. -->
		<button
			type="button"
			class="secondary camera"
			aria-disabled={room <= 0}
			onmousedown={(event) => event.preventDefault()}
			onclick={() => takePhoto(null)}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.5" />
			</svg>
			<span>{m.viewing_photo_short()}</span>
		</button>
		<!-- Pressing it keeps the focus in a field until the click: saving a note at the
		     press would move the page, and the button, before the tap has landed. -->
		<a
			class="button"
			href="{listingUrl}#rating"
			aria-disabled={leaving}
			onmousedown={(event) => event.preventDefault()}
			onclick={finish}
		>
			{m.viewing_done()}
		</a>
	</div>
</div>

{#if photoStayed}
	<div class="undo-slip" role="alert" style:bottom="calc({barHeight}px + 0.5rem)">
		<span class="undo-text">{m.viewing_photo_remove_failed()}</span>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => (photoStayed = false)}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{:else if removed}
	<div
		class="undo-slip"
		role="status"
		style:bottom="calc({barHeight}px + 0.5rem)"
		onpointerenter={() => (removedHeld = true)}
		onpointerleave={() => (removedHeld = false)}
		onfocusin={() => (removedHeld = true)}
		onfocusout={() => (removedHeld = false)}
	>
		<span class="undo-text">
			{typeof removed === 'string'
				? m.viewing_photo_removed()
				: m.viewing_removed({ item: removed.text })}
		</span>
		<button type="button" class="link" onclick={undoFromSlip}>{m.feed_undo()}</button>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={settleRemoved}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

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

	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.jump {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.jump button {
		flex: 1 1 auto;
		min-height: 2.75rem;
		padding-inline: 0.3rem;
		font-size: 0.875rem;
		letter-spacing: 0.02em;
	}

	h1 {
		margin: 0.75rem 0 0.15rem;
		overflow-wrap: anywhere;
	}

	.shared {
		margin: 0.75rem 0 0;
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

	ul:focus,
	h2:focus {
		outline: none;
	}

	li {
		margin: 0;
		padding: 0.25rem 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	li {
		padding-block: 0.6rem 0.35rem;
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
		font-family: var(--font-label);
		font-size: 1.05rem;
		font-weight: 700;
	}

	/* Enlarged text puts the status under the name instead of squeezing it. */
	.line > span:first-child {
		flex: 1 1 8rem;
		min-width: 0;
	}

	.tick > span {
		min-width: 0;
	}

	/* A question ticks on its whole line, tall enough for a thumb while walking around. */
	.tick {
		flex-wrap: nowrap;
		align-items: center;
		justify-content: flex-start;
		min-height: 2.75rem;
		cursor: pointer;
	}

	.tick input {
		flex: none;
		width: 1.6rem;
		height: 1.6rem;
		margin: 0;
		accent-color: var(--color-accent);
	}

	.line q {
		display: block;
		font-family: var(--font-body);
		font-style: italic;
		font-weight: 400;
	}

	/* The space is there from the start: saving must not move the rows under a thumb. */
	.state {
		flex: 0 0 6.5rem;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		overflow: hidden;
		height: 1.75rem;
		font-family: var(--font-body);
		font-weight: 400;
		white-space: nowrap;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.9rem;
		min-height: 2.75rem;
	}

	/* In line with the question's text, past its box. */
	.under-text {
		padding-left: 2.35rem;
	}

	.controls .state {
		flex: 1 1 6.5rem;
		justify-content: flex-start;
	}

	.controls .link,
	.remove {
		min-height: 2.75rem;
	}

	/* One tap says how it was. Never coloured by value, like the score. */
	.marks {
		flex: 1 1 11rem;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.3rem;
	}

	.marks button {
		justify-self: stretch;
		min-height: 2.75rem;
		padding-inline: 0.4rem;
	}

	.marks button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.theirs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.9rem;
		margin-block: 0.35rem;
	}

	.theirs p {
		flex: 1 0 100%;
		margin: 0;
	}

	.theirs .link {
		min-height: 2.75rem;
	}

	.other {
		display: block;
		font-weight: 700;
		white-space: pre-line;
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

	.photos {
		display: grid;
		gap: 0.6rem;
		padding: 0.75rem;
	}

	.photos p {
		margin: 0;
	}

	.take {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.take button {
		flex: 1 1 8rem;
		min-height: 2.75rem;
	}

	.saved-notes {
		border-top: 1px solid var(--color-border);
	}

	.earlier {
		border-top: 1px solid var(--color-border);
	}

	.earlier summary {
		display: flex;
		align-items: center;
		min-height: 2.75rem;
		padding-inline: 0.75rem;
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
		padding-block: 0.3rem;
	}

	/* The text gives way first, so both buttons stay on one line. */
	.done-bar p:not(.warning) {
		flex: 1 1 5rem;
	}

	.done-bar .button,
	.camera {
		min-height: 2.75rem;
	}

	.camera {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}

	.camera svg {
		width: 1.35rem;
		height: 1.35rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linejoin: round;
	}

	/* The narrowest phones: each check on one row, and the bar on one line. */
	@media (max-width: 22.5em) {
		.controls {
			column-gap: 0.6rem;
		}

		.marks {
			flex-basis: 10rem;
		}

		.marks button {
			padding-inline: 0.2rem;
		}

		.done-bar {
			gap: 0.5rem;
		}

		.done-bar p:not(.warning) {
			flex-basis: 4rem;
		}

		.camera {
			padding-inline: 0.7rem;
		}

		.camera span {
			position: absolute;
			clip-path: inset(50%);
		}
	}

	/* A small phone: the button above says the same as the first heading. */
	@media (max-height: 40em) {
		.viewing-page {
			gap: 0.75rem;
		}

		section:first-of-type h2 {
			position: absolute;
			clip-path: inset(50%);
		}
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
