<script lang="ts">
	// The page for use during a viewing (issue #193, spec 7.15), in four steps
	// with one on the screen at a time: look, ask, measure and rate. The camera
	// and the note are in the bar on every step. Saves by itself
	// (viewing-sync.svelte.ts). Every step stays in the page, so that what is
	// half typed in one is still there after a look at another.
	import { flushSync, onMount, untrack } from 'svelte';
	import { beforeNavigate, goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page as pageState } from '$app/state';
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
	import { ratingChanges } from '#lib/listings/rating-changes.ts';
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
		VIEWING_STEPS,
		isViewingStep,
		itemLabel,
		markLabel,
		sameItem,
		textProblem,
		viewingItems,
		type ViewingItem,
		type ViewingKind,
		type ViewingNote,
		type ViewingProblem,
		type ViewingStep
	} from '#lib/viewing.ts';
	import { MAX_PHOTOS, type GridPhoto, type ViewingPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import { focusPhoto, Removal } from '#lib/viewing/removal.svelte.ts';
	import SaveBar from '#lib/viewing/SaveBar.svelte';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
	import {
		isDoor,
		measuredCount,
		measureKey,
		type Measure,
		type MeasureChange
	} from '#lib/plan-measure.ts';
	import type { ListingRatings } from '#lib/ratings.ts';
	import type { PageProps } from './$types';
	import RatingCard from '../RatingCard.svelte';
	import MeasurePart from './MeasurePart.svelte';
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
				photos: data.photos,
				measures: data.measures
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
				step: 'look' as const,
				kind: 'check' as const,
				title: m.viewing_checks(),
				add: m.viewing_add_check(),
				open: m.viewing_add_check_open()
			},
			{
				step: 'ask' as const,
				kind: 'question' as const,
				title: m.viewing_questions(),
				add: m.viewing_add_question(),
				open: m.viewing_add_question()
			}
		].map((section) => {
			const own = items.filter((item) => item.kind === section.kind);
			return { ...section, items: own, done: own.filter((item) => item.done).length };
		})
	);
	const stepName: Record<ViewingStep, () => string> = {
		look: () => m.viewing_step_look(),
		ask: () => m.viewing_step_ask(),
		measure: () => m.measure_title(),
		rate: () => m.viewing_step_rate()
	};
	const asksFor = pageState.url.searchParams.get('step');
	let step = $state<ViewingStep>(isViewingStep(asksFor) ? asksFor : 'look');
	let next = $derived(VIEWING_STEPS[VIEWING_STEPS.indexOf(step) + 1]);

	/** Shows a step. The address follows, so that a reloaded page opens on it. */
	function show(to: ViewingStep) {
		if (to === step) return;
		flushSync(() => (step = to));
		// Not a step back for the phone's back button: that leaves the viewing, as the arrow does.
		const url = `${resolve('/(app)/listings/[id]/viewing', { id: data.listing.id })}?step=${to}`;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query
		void replaceState(url, pageState.state);
	}

	/** On to the next step, from its top; its heading is read out. */
	function goOn() {
		if (!next) return;
		show(next);
		scrollTo({ top: 0, behavior: 'instant' });
		document.getElementById(`viewing-${step}`)?.focus({ preventScroll: true });
	}

	// The rating is the member's own, so it is no part of the shared list. It
	// follows the other phone too: both may be rating in the stairwell.
	let latestRatings = $state.raw<ListingRatings | null>(null);
	let ratings = $derived(ratingChanges.over(data.listing.id, latestRatings ?? data.ratings));
	/** Saves whose result is not on the page yet. */
	let ratingSaves: (() => void)[] = [];
	/** The questions are numbered: with poor reception an old answer can come after a newer one. */
	let ratingsAsked = 0;
	let ratingsShown = 0;
	async function readRatings() {
		const number = ++ratingsAsked;
		const settled = ratingSaves;
		try {
			const response = await fetch(`${location.pathname}?ratings`, {
				headers: { accept: 'application/json' }
			});
			if (!response.ok) return;
			const read = (await response.json()) as ListingRatings;
			if (number < ratingsShown) return;
			ratingsShown = number;
			latestRatings = read;
			ratingSaves = ratingSaves.filter((done) => !settled.includes(done));
			for (const done of settled) done();
		} catch {
			// No reception: the next round asks again.
		}
	}
	const ratingSaved = (done: () => void) => {
		ratingSaves = [...ratingSaves, done];
		void readRatings();
	};
	const RATINGS_MS = 5000;
	$effect(() => {
		if (step !== 'rate') return;
		const round = setInterval(() => {
			const waiting = ratingSaves.length > 0 || !ratings.other?.revealed;
			if (waiting && document.visibilityState === 'visible') void readRatings();
		}, RATINGS_MS);
		return () => clearInterval(round);
	});
	let telling = $state(false);
	/** Everything else here saves by itself; a rating that is only picked must be said. */
	let ratingDrafted = $state(false);

	/** What a step's button says about it. */
	let stepState = $derived.by<Record<ViewingStep, string>>(() => {
		const [look, ask] = sections;
		const of = ({ done, items }: typeof look) =>
			items.length > 0
				? m.viewing_step_count({ done, total: items.length })
				: m.viewing_step_none();
		const measured = measuredCount(sync.measures);
		return {
			look: of(look),
			ask: of(ask),
			measure:
				measured === 0
					? m.viewing_step_optional()
					: measured === 1
						? m.viewing_step_measured_one()
						: m.viewing_step_measured({ count: measured }),
			rate: ratingDrafted
				? m.viewing_step_unsaved()
				: !ratings.mine
					? m.viewing_step_after()
					: ratings.mine.overall === null
						? m.viewing_step_rated()
						: m.viewing_step_count({ done: ratings.mine.overall, total: 5 })
		};
	});

	// What was there when the page opened is folded; what either member adds shows.
	const before = untrack(() => new Set(data.notes.map((note) => note.id)));
	let newNotes = $derived(sync.notes.filter((note) => !before.has(note.id)).toReversed());
	let earlierNotes = $derived(sync.notes.filter((note) => before.has(note.id)).toReversed());
	let mapUrl = $derived(externalMapUrl(data.listing));
	/** A length that cannot be read. */
	let notMeasured = $state(false);
	let measurePart = $state<{ show: (key: string) => void }>();
	function showMeasure(key: string) {
		show('measure');
		measurePart?.show(key);
	}
	/** The rooms whose measurements are not used until a member has said that they are right. */
	let asked = $state<string[]>([]);
	// The furniture page leads here about a question; it is known once the drawing has loaded.
	let isAnswering = pageState.url.searchParams.has('answer');
	$effect(() => {
		if (!isAnswering || asked.length === 0) return;
		isAnswering = false;
		showMeasure(asked[0]);
	});
	let hasProblem = $derived(
		notMeasured ||
			items.some((item) => item.problem || item.theirs) ||
			sync.measures.some((measure) => measure.theirs)
	);

	/** Answer fields opened by hand; one with an answer is always open. */
	let opened = $state<Record<string, boolean>>({});
	/** The text of the field being typed in, which a save must not tidy under the cursor. */
	let typing = $state<{ item: string; text: string } | null>(null);
	let adding = $state<Record<ViewingKind, string>>({ check: '', question: '' });
	/** The field for an item of one's own, behind its button until it is wanted. */
	let adder = $state<Record<ViewingKind, boolean>>({ check: false, question: false });
	let addProblem = $state<{ kind: ViewingKind; text: string } | null>(null);
	let noteProblem = $state<string | null>(null);

	let photoProblem = $state<string | null>(null);
	let leaveBlocked = $state<'offline' | 'refused' | 'rating' | null>(null);
	// The message is about the last try to leave: it goes with the next thing done.
	$effect(() => {
		void sync.edits;
		void ratingDrafted;
		leaveBlocked = null;
		photoProblem = null;
	});
	let barHeight = $state(0);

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
	let noteOpen = $state(false);
	let hasDraft = $derived(sync.pending.draft.trim() !== '' && !noteOpen);
	/** Said on the other steps; on its own step the form and its button are in sight. */
	let ratingWaits = $derived(ratingDrafted && step !== 'rate');
	let trouble = $derived(leaveBlocked ?? (waiting ? 'waiting' : null));

	/** The bar is only its buttons until something needs a look or is on its way. */
	let barSays = $derived(
		Boolean(trouble || photoProblem || hasProblem || hasDraft || ratingWaits || asked.length > 0) ||
			photos.count > 0
	);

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
			else if (now === 'rating') announced = m.viewing_leave_rating();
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

	function openAdder(kind: ViewingKind) {
		flushSync(() => (adder[kind] = true));
		document.getElementById(`add-${kind}`)?.focus();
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

	let noteSheet = $state<HTMLDialogElement>();
	/** Within the tap, or an iPhone opens no keyboard. */
	function openNote() {
		noteSheet?.showModal();
		noteOpen = true;
		noteField?.focus({ preventScroll: true });
	}
	/** Saves and closes; a note that cannot be saved stays open, with the reason. */
	function closeNote() {
		saveNote();
		if (!noteProblem) noteSheet?.close();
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
		removal.settle();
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

	/** What was just removed, an item, a photo's id or a room's measurements, with its undo. */
	const removal = new Removal<ViewingItem | Measure | string>((what) => {
		if (typeof what === 'string') return photos.removeHidden(what, (id) => sync.photoRemoved(id));
	});
	let removedPhoto = $derived(typeof removal.what === 'string' ? removal.what : null);

	function remove(item: ViewingItem) {
		sync.remove(item.kind, item.item);
		removal.start(item);
		// The row and its button are gone: focus stays in the list.
		list[item.kind]?.focus();
	}

	function removeMeasure(measure: Measure) {
		const { plan_url, room, x, y } = measure;
		sync.measure({ plan_url, room, x, y, remove: true });
		removal.start($state.snapshot(measure));
	}

	function hidePhoto(id: string) {
		photos.hide(id);
		removal.start(id);
		photoProblem = null;
	}

	function undoRemove() {
		const last = removal.take();
		if (typeof last === 'string') photos.restore(last);
		else if (last && 'room' in last) {
			const { plan_url, room, x, y, width_cm, length_cm, height_cm, width_ok, length_ok, door_cm } =
				last;
			const sides = room
				? { width_cm, length_cm, width_ok, length_ok }
				: isDoor(last)
					? { door_cm }
					: { height_cm };
			sync.measure({ plan_url, room, x, y, ...sides });
			flushSync();
			showMeasure(measureKey(last));
		} else if (last) {
			sync.restore(last);
			list[last.kind]?.focus();
		}
	}

	/** The same from the slip, which goes away with its button. */
	function undoFromSlip() {
		const id = removedPhoto;
		undoRemove();
		if (id === null) return;
		show('look');
		flushSync();
		focusPhoto(page, id, photoHeading);
	}

	function memberName(id: string | null): string {
		return (id && data.members[id]) || m.member_unknown();
	}

	/** To the first thing that cannot be saved: a text, a length or a question about both. */
	function toProblem() {
		const first = page?.querySelector<HTMLElement>(
			'[data-step] [aria-invalid="true"], [data-step] .doubt button'
		);
		const inStep = first?.closest<HTMLElement>('[data-step]')?.dataset.step;
		if (isViewingStep(inStep)) show(inStep);
		const folded = first?.closest('details');
		if (folded) folded.open = true;
		first?.scrollIntoView({ block: 'center', behavior: 'instant' });
		first?.focus({ preventScroll: true });
	}

	/** To the button that saves the rating. */
	function toRating() {
		show('rate');
		const save = page?.querySelector<HTMLElement>('.rating-form button[type="submit"]');
		save?.scrollIntoView({ block: 'center', behavior: 'instant' });
		save?.focus({ preventScroll: true });
	}

	/** Short enough for the space every row keeps for it, so nothing moves when it appears. */
	function stamp(by: string | null, at: string): string {
		const day = (value: string | number) =>
			new Date(value).toLocaleDateString('en-CA', { timeZone: data.timeZone });
		const time =
			day(at) === day(Date.now())
				? formatTime(at, data.timeZone)
				: formatShortDate(at, data.timeZone);
		return m.viewing_changed_by({ who: memberName(by), time });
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
		if (leaveBlocked === 'refused' || leaveBlocked === 'rating') return;
		if (refused()) {
			navigation.cancel();
			leaveBlocked = 'refused';
			if (hasProblem) toProblem();
			else openNote();
		} else if (ratingDrafted) {
			// It stays on this phone, but the other member would wait for it.
			navigation.cancel();
			toRating();
			leaveBlocked = 'rating';
		}
	});

	function refused(): boolean {
		return hasProblem || textProblem(sync.pending.draft, MAX_NOTE_CHARS) !== null;
	}

	let page = $state<HTMLElement>();
	let leaving = $state(false);
	let listingUrl = $derived(resolve('/(app)/listings/[id]', { id: data.listing.id }));

	/** Waits a moment for what is on its way, so the home's page has it too. */
	async function finish(event: MouseEvent) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (leaving) return event.preventDefault();
		saveNote();
		const removing = removedPhoto !== null;
		removal.settle();
		const asks = refused() || (ratingDrafted && leaveBlocked !== 'rating');
		if (!navigator.onLine || asks || (unsaved === 0 && !removing)) return;
		event.preventDefault();
		leaving = true;
		await Promise.race([
			Promise.all([sync.settled(), photos.settled()]),
			new Promise((done) => setTimeout(done, 3000))
		]);
		leaving = false;
		await goto(listingUrl);
	}
</script>

<svelte:head>
	<title>{m.viewing_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<!-- Closed within the undo's time: the member did remove it. -->
<svelte:window
	ononline={() => (leaveBlocked = null)}
	onpagehide={() => {
		removal.settle();
		tellOnLeave();
	}}
/>

{#snippet status(item: ViewingItem)}
	<span class="state small muted">
		{#if item.unsaved}
			<span class="badge muted">{m.viewing_not_saved()}</span>
		{:else if item.done || item.answer}
			{item.updatedAt ? stamp(item.updatedBy, item.updatedAt) : ''}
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

{#snippet photoPart()}
	<div class="photo-part">
		<h3 tabindex="-1" bind:this={photoHeading}>
			{m.viewing_photos()}
			{#if shownPhotos.length > 0}<span class="carbon">{shownPhotos.length}</span>{/if}
		</h3>
		<div class="sheet photos">
			<div class="take">
				<button
					type="button"
					class="secondary"
					aria-disabled={room <= 0}
					onclick={() => takePhoto(null, library)}
				>
					{m.viewing_photo_choose()}
				</button>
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
		</div>
	</div>
{/snippet}

<!-- No preloading: data read as a finger lands is older than what the tap saves. -->
<div class="viewing-page" data-sveltekit-preload-data="false" bind:this={page}>
	<header>
		<a class="tap back" href={listingUrl}>← {m.viewing_back()}</a>
		<h1>{listingName(data.listing)}</h1>
		<div class="top">
			{#if data.viewingAt}
				<span class="carbon">
					{data.viewingToday
						? m.viewing_today({ time: formatTime(data.viewingAt, data.timeZone) })
						: formatWeekdayTime(data.viewingAt, data.timeZone)}
				</span>
			{:else}
				<span class="badge muted">{m.viewing_none_booked()}</span>
			{/if}
			{#if mapUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an outside site -->
				<a class="tap" href={mapUrl} target="_blank" rel="noopener noreferrer">
					{m.viewing_map()} ↗
				</a>
			{/if}
		</div>
	</header>

	<nav class="steps" aria-label={m.viewing_steps()}>
		{#each VIEWING_STEPS as name (name)}
			<button
				type="button"
				class="secondary"
				aria-current={step === name ? 'step' : undefined}
				onclick={() => show(name)}
			>
				{stepName[name]()}
				<span class="step-state">{stepState[name]}</span>
			</button>
		{/each}
	</nav>

	{#each sections as section (section.kind)}
		<section
			aria-labelledby="viewing-{section.step}"
			data-step={section.step}
			hidden={step !== section.step}
		>
			<h2 id="viewing-{section.step}" class="visually-hidden" tabindex="-1">{section.title}</h2>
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
								<div class="check">
									<div class="name">{@render label(item)}</div>
									<div class="how">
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
										{@render status(item)}
									</div>
									<!-- After the marks, which bring them out: that is the order they are used and
									     read in. The room is kept from the start, so that a tap never moves the
									     next row from under the thumb. -->
									<div class="controls">
										{#if item.own}{@render removeButton(item)}{/if}
										{#if !open}
											<button
												type="button"
												class="link"
												class:later={!item.done}
												aria-label={m.viewing_note_for({ item: item.text })}
												onclick={(event) => openAnswer(item, event.currentTarget.closest('li'))}
											>
												{m.viewing_write()}
											</button>
										{/if}
										<button
											type="button"
											class="link"
											class:later={!item.done}
											aria-label={m.viewing_photo_for({ item: item.text })}
											aria-disabled={room <= 0}
											onclick={() => takePhoto(item.item)}
										>
											{m.viewing_photo_short()}
										</button>
									</div>
								</div>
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
								<div class="controls under-text">
									{#if !open}
										<button
											type="button"
											class="link"
											aria-label={m.viewing_write_for({ item: item.text })}
											onclick={(event) => openAnswer(item, event.currentTarget.closest('li'))}
										>
											{m.viewing_reply()}
										</button>
									{/if}
									{@render status(item)}
									{#if item.own}{@render removeButton(item)}{/if}
								</div>
							{/if}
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
						</li>
					{/each}
				</ul>
				{#if !adder[section.kind] && section.items.length > 0}
					<button type="button" class="link add-open" onclick={() => openAdder(section.kind)}>
						{section.open}
					</button>
				{:else}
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
				{/if}
			</div>
			{#if section.kind === 'check'}{@render photoPart()}{/if}
		</section>
	{/each}

	<section aria-labelledby="viewing-measure" data-step="measure" hidden={step !== 'measure'}>
		<h2 id="viewing-measure" class="visually-hidden" tabindex="-1">{m.measure_title()}</h2>
		<MeasurePart
			listing={data.listing.id}
			plans={data.plans}
			measures={sync.measures}
			named={sync.pending.rooms}
			who={memberName}
			{stamp}
			bind:this={measurePart}
			onmeasure={(change: MeasureChange) => sync.measure(change)}
			onremove={removeMeasure}
			onsettle={(key: string, keep: 'mine' | 'theirs') => sync.settleMeasure(key, keep)}
			onroom={(room: string, keep: boolean) => (keep ? sync.keepRoom(room) : sync.dropRoom(room))}
			bind:invalid={notMeasured}
			bind:asked
		/>
	</section>

	<section aria-labelledby="viewing-rate" data-step="rate" hidden={step !== 'rate'}>
		<h2 id="viewing-rate" class="visually-hidden" tabindex="-1">{m.rating_title()}</h2>
		<div class="sheet rate">
			<RatingCard
				listingId={data.listing.id}
				userId={data.userId}
				name={listingName(data.listing)}
				{ratings}
				otherName={other}
				heading={false}
				headingLevel={2}
				aiAvailable={data.aiAvailable}
				reload={ratingSaved}
				bind:telling
				bind:drafted={ratingDrafted}
			/>
		</div>
	</section>

	{#if step !== 'rate'}
		<p class="shared small muted">
			{#if other}{m.viewing_shared_with({ name: other })}{/if}
			{#if unsaved > 0}{m.viewing_saving()}{:else if !ratingDrafted}{m.viewing_all_saved_line()}{/if}
		</p>
	{/if}

	<!-- Here, and not in a step: the camera is used from every one of them. -->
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
	<PhotoStage
		bind:this={stage}
		photos={shownPhotos}
		title={listingName(data.listing)}
		onremove={hidePhoto}
		removed={removedPhoto}
		onundo={undoRemove}
		onempty={() => photoHeading?.focus({ preventScroll: true })}
	/>

	<!-- Always in reach: the camera, the note and the way on. It speaks only when something
	     needs a look or is on its way; that all is saved is said under the step. -->
	<p class="visually-hidden" role="status">{announced}</p>
	{#snippet says()}
		{#if leaveBlocked}
			{leaveBlocked === 'offline'
				? m.viewing_offline_leave()
				: leaveBlocked === 'rating'
					? m.viewing_leave_rating()
					: m.viewing_leave_refused()}
		{:else if photoProblem}
			{photoProblem}
		{:else if hasProblem}
			{m.viewing_needs_fix_short()}
			<button type="button" class="link tap" onclick={toProblem}>{m.viewing_show_it()}</button>
		{:else if waiting}
			{waiting}
			<button type="button" class="link tap" onclick={retry}>{m.viewing_retry()}</button>
		{:else if photos.count > 0}
			{sending}
		{:else if hasDraft}
			{m.viewing_note_open()}
			<button type="button" class="link tap" onclick={openNote}>{m.viewing_show_it()}</button>
		{:else if ratingWaits}
			{m.viewing_rating_open()}
			<button type="button" class="link tap" onclick={toRating}>{m.viewing_show_it()}</button>
		{:else if asked.length > 0}
			{asked.length === 1
				? m.measure_waiting_one({ room: asked[0].split('\n')[1] })
				: m.measure_waiting({ count: asked.length })}
			<button type="button" class="link tap" onclick={() => showMeasure(asked[0])}>
				{m.measure_answer()}
			</button>
		{/if}
	{/snippet}
	<SaveBar bind:height={barHeight} always warning={!!barSays} message={barSays ? says : undefined}>
		<!-- Photos and checks take turns: the camera is wherever the member is. -->
		<button
			type="button"
			class="secondary bar-button"
			aria-disabled={room <= 0}
			onmousedown={(event) => event.preventDefault()}
			onclick={() => takePhoto(null)}
		>
			{m.viewing_photo_short()}
		</button>
		<button type="button" class="secondary bar-button" onclick={openNote}>
			{m.viewing_note_short()}
			{#if newNotes.length > 0}<span class="carbon">{newNotes.length}</span>{/if}
		</button>
		<!-- Pressing it keeps the focus in a field until the click: a field that is left can move
		     the page, and the button, before the tap has landed. -->
		{#if next}
			<button
				type="button"
				class="bar-button on"
				onmousedown={(event) => event.preventDefault()}
				onclick={goOn}
			>
				{m.viewing_next({ step: stepName[next]() })}
			</button>
		{:else}
			<a
				class="button bar-button on"
				class:secondary={!ratings.mine}
				href={listingUrl}
				aria-disabled={leaving}
				onmousedown={(event) => event.preventDefault()}
				onclick={finish}
			>
				{ratings.mine ? m.viewing_finished() : m.viewing_back()}
			</a>
		{/if}
	</SaveBar>
</div>

<!-- From the top: an iPhone's keyboard covers whatever is fixed to the bottom. -->
<dialog
	class="sheet note"
	aria-labelledby="viewing-note-title"
	bind:this={noteSheet}
	onclose={() => {
		noteOpen = false;
		saveNote();
	}}
	onclick={(event) => {
		// A tap beside the sheet closes it.
		if (event.target === noteSheet) noteSheet?.close();
	}}
>
	<div class="note-head">
		<h2 id="viewing-note-title">{m.viewing_note()}</h2>
		<button type="button" class="link" onclick={() => noteSheet?.close()}>
			{m.viewing_note_close()}
		</button>
	</div>
	<form
		class="add"
		onsubmit={(event) => {
			event.preventDefault();
			closeNote();
		}}
	>
		<textarea
			rows="3"
			bind:this={noteField}
			aria-labelledby="viewing-note-title"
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
			}}></textarea>
		<p id="viewing-note-hint" class="small muted">{m.viewing_note_hint()}</p>
		<MicButton {dictation} helpId="viewing-note-speech" field={noteField} />
		<button type="submit">{m.viewing_note_add()}</button>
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
</dialog>

<UndoSlip
	{removal}
	text={(what: ViewingItem | Measure | string) =>
		typeof what === 'string'
			? m.viewing_photo_removed()
			: 'room' in what
				? isDoor(what)
					? m.measure_removed_door()
					: m.measure_removed({ room: what.room || m.measure_ceiling() })
				: m.viewing_removed({ item: what.text })}
	onundo={undoFromSlip}
	{barHeight}
/>

<style>
	.viewing-page {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.75rem;
		overflow-wrap: break-word;
	}

	header > * {
		margin: 0;
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
	}

	/* The steps of the viewing, all in sight, so that either of two members can
	   take any of them. */
	.steps {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(4.25rem, 1fr));
		gap: 0.4rem;
	}

	.steps button {
		display: grid;
		justify-items: center;
		align-content: center;
		justify-self: stretch;
		min-height: 3.25rem;
		padding: 0.35rem 0.2rem;
		line-height: 1.2;
	}

	.steps button[aria-current] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	.step-state {
		font-family: var(--font-body);
		font-size: 0.8rem;
		font-weight: 400;
		letter-spacing: 0;
		text-transform: none;
	}

	section[hidden] {
		display: none;
	}

	h1 {
		margin: 0.75rem 0 0.15rem;
		overflow-wrap: anywhere;
	}

	.shared {
		margin: 0;
	}

	.carbon {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.photo-part {
		margin-top: 1.25rem;
	}

	h3 {
		margin: 0 0 0.4rem;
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
	h2:focus,
	h3:focus {
		outline: none;
	}

	li {
		margin: 0;
		padding: 0.25rem 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	li {
		padding-block: 0.4rem 0.1rem;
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

	li {
		container-type: inline-size;
	}

	/* The check on the left, how it was on the right, and under the check what can be added. */
	.check {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		column-gap: 0.75rem;
	}

	/* A narrow phone or enlarged text puts one under the other. */
	@container (max-width: 18.5em) {
		.check {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.name {
		padding-top: 0.15rem;
		font-family: var(--font-label);
		font-size: 1.05rem;
		font-weight: 700;
		line-height: 1.25;
	}

	@container (min-width: 18.51em) {
		.how {
			grid-column: 2;
			grid-row: 1 / span 2;
		}
	}

	.how .state {
		height: 1.4rem;
	}

	.later {
		visibility: hidden;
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

	.controls .link {
		min-width: 2.75rem;
		min-height: 2.75rem;
		text-align: left;
	}

	/* One tap says how it was. Never coloured by value, like the score. */
	.marks {
		display: flex;
	}

	.marks button {
		min-width: 2.75rem;
		min-height: 2.75rem;
		margin-left: -1px;
		padding-inline: 0.5rem;
		border-radius: 0;
		letter-spacing: 0.02em;
	}

	.marks button:first-child {
		margin-left: 0;
		border-radius: var(--radius) 0 0 var(--radius);
	}

	.marks button:last-child {
		border-radius: 0 var(--radius) var(--radius) 0;
	}

	.marks button:focus-visible {
		z-index: 1;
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

	.add-open {
		min-height: 2.75rem;
		padding-inline: 0.75rem;
	}

	.rate {
		padding: 0.75rem;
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

	/* The space beside the words gives way as the text grows, so that the camera and the note
	   keep to one line and the bar leaves room for the rows. */
	.bar-button {
		flex: 1 1 auto;
		padding-inline: clamp(8px, calc(45.6px - 1.75rem), 1.1rem);
	}

	.on {
		flex-grow: 8;
		justify-content: center;
		text-align: center;
	}

	/* On a phone from the top edge; beside a wide page the sheet's own place. */
	@media (max-width: 39.99rem) {
		dialog.note {
			inset: 0 0 auto;
			max-height: 100dvh;
			padding-top: env(safe-area-inset-top);
			border-top: none;
			border-bottom: 1px solid var(--color-keyline);
			border-radius: 0 0 var(--radius) var(--radius);
		}

		dialog.note[open] {
			animation-name: none;
		}
	}

	dialog.note {
		padding-inline: 0;
	}

	.note-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.25rem 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}

	.note-head h2 {
		margin: 0;
		font-size: 1.2rem;
	}

	.note-head button {
		min-width: 2.75rem;
		min-height: 2.75rem;
		text-align: right;
	}

	/* The narrowest phones: the bar on one line. */
	@media (max-width: 22.5em) {
		.bar-button {
			padding-inline: 8px;
			letter-spacing: 0.02em;
		}
	}

	/* A small phone needs the room for the rows. */
	@media (max-height: 40em) {
		.viewing-page {
			gap: 0.75rem;
		}
	}
</style>
