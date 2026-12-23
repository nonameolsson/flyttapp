<script lang="ts">
	// The report itself: the rooms, the meters and keys, and the faults found
	// later, shared by the household. Saves by itself (inspection-sync.svelte.ts)
	// and keeps photos on the phone until the server has them.
	import { flushSync, onDestroy, onMount, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		detailValue,
		DETAIL_COUNTS,
		DETAIL_TEXTS,
		keptInspectionKey,
		lastLook,
		MAX_INSPECTION_PHOTOS,
		MAX_READING,
		MAX_ROOM_NAME,
		MAX_ROOMS,
		nextPosition,
		photoItem,
		progress,
		roomLabel,
		shownFaults,
		shownRooms,
		type DetailField,
		type InspectionPhoto,
		type InspectionProblem,
		type InspectionState
	} from '#lib/inspection.ts';
	import { formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import { textProblem } from '#lib/viewing.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import type { PageData } from './$types';
	import Faults from './Faults.svelte';
	import { InspectionSync } from './inspection-sync.svelte.ts';
	import RoomCard from './RoomCard.svelte';

	let { data, state: saved }: { data: PageData; state: InspectionState } = $props();

	const listingId = untrack(() => data.listing.id);
	const sync = untrack(
		() =>
			new InspectionSync({
				url: resolve('/(app)/listings/[id]/move/inspection', { id: listingId }),
				key: keptInspectionKey(data.userId, listingId),
				state: saved
			})
	);
	const photoUrl = (photo: string) =>
		resolve('/(app)/listings/[id]/move/inspection/photos/[photo]', { id: listingId, photo });
	const photos = untrack(
		() =>
			new PhotoQueue<InspectionPhoto>({
				userId: data.userId,
				listingId,
				scope: 'inspection',
				url: photoUrl,
				onsaved: (photo) => sync.photoSaved(photo),
				resolveItem: sync.resolvePhotoItem
			})
	);
	onMount(sync.start);
	onMount(photos.start);

	let rooms = $derived(shownRooms(sync.rooms, sync.pending));
	let faults = $derived(shownFaults(sync.faults, sync.pending));
	let done = $derived(progress(rooms));
	let language = $derived(getLocale());

	const problemText: Record<InspectionProblem, () => string> = {
		invalid: () => m.viewing_invalid(),
		personnummer: () => m.viewing_personnummer(),
		full: () => m.inspection_full()
	};

	/** The field being typed in, which a save must not tidy under the cursor. */
	let typing = $state<{ field: DetailField; text: string } | null>(null);
	function typed(field: DetailField): string {
		if (typing?.field === field) return typing.text;
		return sync.pending.details[field] ?? String(sync.details[field] ?? '');
	}
	function detailProblem(field: DetailField): string | null {
		const waiting = sync.pending.details[field];
		if (waiting === undefined) return null;
		const parsed = detailValue(field, waiting);
		if (!('problem' in parsed)) return null;
		if (field === 'inspected_on') return m.inspection_date_invalid();
		if (field === 'keys' || field === 'tags') return m.inspection_count_invalid();
		return problemText[parsed.problem]();
	}

	/** The date as it will be saved, for the last look. */
	let inspectedOn = $derived.by(() => {
		const parsed = detailValue(
			'inspected_on',
			sync.pending.details.inspected_on ?? sync.details.inspected_on
		);
		return 'value' in parsed ? String(parsed.value) : sync.details.inspected_on;
	});
	let look = $derived(lastLook(inspectedOn, data.today));

	const readingLabels = {
		electricity: () => m.inspection_electricity(),
		water: () => m.inspection_water(),
		heating: () => m.inspection_heating(),
		keys: () => m.inspection_keys(),
		tags: () => m.inspection_tags()
	};

	const memberName = (id: string | null) => (id && data.members[id]) || m.member_unknown();

	// Photos

	const roomNames = $derived(new Map(rooms.map((room) => [room.id, roomLabel(room)])));
	const faultTexts = $derived(new Map(faults.map((fault) => [fault.id, fault.body])));
	/** What a photo shows, by the name the queue has for it. */
	function shows(item: string | null): string | null {
		const [kind, id] = item?.split(':') ?? [];
		return (kind === 'room' ? roomNames.get(id) : faultTexts.get(id)) ?? null;
	}
	const caption = (item: string | null, rest: string) => {
		const what = shows(item);
		return what ? `${what} · ${rest}` : rest;
	};

	/** On the server first, then what this phone still has to send. */
	let shownPhotos = $derived.by<GridPhoto[]>(() => {
		const badge =
			photos.failed || photos.full ? m.viewing_not_saved() : m.viewing_photo_on_its_way();
		return [
			...sync.photos.map((photo) => {
				const item = photoItem(photo);
				const { id } = photo;
				return {
					id,
					item,
					src: photos.local[id]?.photo ?? photoUrl(id),
					small: photos.local[id]?.small ?? `${photoUrl(id)}?size=small`,
					caption: caption(
						item,
						m.viewing_changed_by({
							who: memberName(photo.uploaded_by),
							time: formatShortDateTime(photo.taken_at, data.timeZone)
						})
					)
				};
			}),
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
	/** A photo of a room or fault that is gone is shown with the home's. */
	let otherPhotos = $derived(shownPhotos.filter((photo) => shows(photo.item) === null));

	let photoProblem = $state<string | null>(null);
	let announced = $state('');
	let camera = $state<HTMLInputElement>();
	let library = $state<HTMLInputElement>();
	let heading = $state<HTMLElement>();
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	const openPhoto = (id: string, opener: HTMLElement) => stage?.open(id, opener);

	/** How many more the report takes. */
	let room = $derived(MAX_INSPECTION_PHOTOS - shownPhotos.length - photos.preparing);
	const noRoom = () => m.viewing_photo_no_room({ max: MAX_INSPECTION_PHOTOS });
	let target: string | null = null;

	/** Opens the camera, or the library, for a room, a fault or the home; only within a tap. */
	function takePhoto(item: string | null, from: 'camera' | 'library') {
		if (room <= 0) {
			photoProblem = announced = noRoom();
			return;
		}
		target = item;
		(from === 'camera' ? camera : library)?.click();
	}

	const photoCount = (count: number) =>
		count === 1 ? m.viewing_count_photos_one() : m.viewing_count_photos({ count });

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
		const unreadable = await photos.add(files, target);
		if (unreadable > 0) photoProblem = m.viewing_photo_unreadable();
		else if (leftOut > 0)
			photoProblem = m.viewing_photo_left_out({
				count: photoCount(leftOut),
				max: MAX_INSPECTION_PHOTOS
			});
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

	// Removing a photo, with its undo, as on the viewing page.

	/** A photo that was just removed and can still be brought back. */
	let removed = $state<string | null>(null);
	let removedHeld = $state(false);
	/** A photo's removal did not reach the server, so it is back. */
	let photoStayed = $state(false);
	$effect(() => {
		if (!removed || removedHeld) return;
		const timer = setTimeout(settleRemoved, 10_000);
		return () => clearTimeout(timer);
	});

	/** On the server only once the undo has passed: it cannot be put back from there. */
	function settleRemoved() {
		const id = removed;
		removed = null;
		if (id) void removePhoto(id);
	}
	onDestroy(settleRemoved);

	async function removePhoto(id: string) {
		if (await photos.remove(id)) sync.photoRemoved(id);
		else photoStayed = true;
		photos.restore(id);
	}

	function hidePhoto(id: string) {
		settleRemoved();
		photoStayed = false;
		photos.hide(id);
		removed = id;
		removedHeld = false;
		photoProblem = null;
	}

	function undoRemove() {
		const id = removed;
		removed = null;
		if (id) photos.restore(id);
	}

	function undoFromSlip() {
		const id = removed;
		undoRemove();
		if (!id) return;
		flushSync();
		const tile = page?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
		(tile ?? heading)?.focus({ preventScroll: true });
	}

	/** A room or fault and its photos: those still on this phone go with it. */
	function dropPhotosOf(item: string) {
		for (const photo of photos.waiting) if (photo.item === item) void photos.remove(photo.id);
	}

	function removeRoom(id: string) {
		dropPhotosOf(`room:${id}`);
		sync.removeRoom(id);
		heading?.focus();
	}

	function removeFault(id: string) {
		dropPhotosOf(`fault:${id}`);
		sync.removeFault(id);
	}

	// Adding a room

	let newRoom = $state('');
	let newRoomProblem = $state<string | null>(null);

	function addRoom(event: SubmitEvent) {
		event.preventDefault();
		const name = newRoom.trim();
		if (!name) return;
		const problem = textProblem(name, MAX_ROOM_NAME);
		if (problem || rooms.length >= MAX_ROOMS) {
			newRoomProblem = problem ? problemText[problem]() : m.inspection_rooms_full();
			return;
		}
		newRoomProblem = null;
		sync.addRoom('other', name, nextPosition(rooms));
		newRoom = '';
		announced = m.inspection_room_added({ room: name });
	}

	// Saving and leaving

	let unsaved = $derived(sync.count + photos.count);
	let hasProblem = $derived(
		rooms.some((one) => one.problem || one.theirs) ||
			faults.some((fault) => fault.problem) ||
			(['inspected_on', ...DETAIL_TEXTS, ...DETAIL_COUNTS] as const).some(
				(field) => detailProblem(field) !== null
			)
	);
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
	let sending = $derived.by(() => {
		if (photos.count === 0) return m.viewing_saving();
		if (photos.full) return m.viewing_photo_waiting();
		const total = photos.sent + photos.count;
		return total === 1
			? m.viewing_photo_sending_one()
			: m.viewing_photo_sending({ n: photos.sent + 1, total });
	});

	let leaveBlocked = $state<'offline' | 'refused' | null>(null);
	$effect(() => {
		void sync.edits;
		leaveBlocked = null;
		photoProblem = null;
	});

	// Read out when saving stops working and when it works again, not at every save.
	let hadTrouble = false;
	$effect(() => {
		const now = waiting;
		untrack(() => {
			if (now) announced = now;
			else if (hadTrouble && unsaved === 0) announced = m.viewing_all_saved();
			hadTrouble = Boolean(now);
		});
	});

	beforeNavigate((navigation) => {
		if (navigation.willUnload) return;
		// Without a connection another page would replace this one with "offline".
		if (!navigator.onLine) {
			navigation.cancel();
			leaveBlocked = 'offline';
			announced = m.viewing_offline_leave();
			return;
		}
		// What cannot be saved is lost with the page: say so once, at the field.
		if (leaveBlocked !== 'refused' && hasProblem) {
			navigation.cancel();
			leaveBlocked = 'refused';
			announced = m.viewing_leave_refused();
			page?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
		}
	});

	/** The bar covers the bottom of the page: a focused field must stop above it. */
	let barHeight = $state(0);
	$effect(() => {
		const root = document.documentElement;
		root.style.scrollPaddingBottom = `calc(${barHeight}px + 0.75rem)`;
		return () => root.style.removeProperty('scroll-padding-bottom');
	});

	let page = $state<HTMLElement>();
	const planUrl = resolve('/(app)/listings/[id]/move', { id: listingId });
</script>

<svelte:window ononline={() => (leaveBlocked = null)} onpagehide={settleRemoved} />

<div class="inspection" data-sveltekit-preload-data="false" bind:this={page}>
	<header>
		<p class="back">
			<a class="tap" href={planUrl}>← {m.move_title()}</a>
		</p>
		<h1>{m.inspection_title()}</h1>
		<p class="home">{listingName(data.listing)}</p>
		<label class="date">
			{m.inspection_date()}
			<input
				type="date"
				value={typed('inspected_on')}
				aria-invalid={detailProblem('inspected_on') ? 'true' : undefined}
				onfocus={() => (typing = { field: 'inspected_on', text: typed('inspected_on') })}
				oninput={(event) => {
					typing = { field: 'inspected_on', text: event.currentTarget.value };
					sync.setDetail('inspected_on', event.currentTarget.value);
				}}
				onblur={() => {
					typing = null;
					sync.send();
				}}
			/>
		</label>
		{#if detailProblem('inspected_on')}
			<p class="error small" role="alert">{detailProblem('inspected_on')}</p>
		{/if}
		<p class="small muted">{m.inspection_own_record()}</p>
		<p class="progress">
			{m.inspection_progress({ checked: done.checked, total: done.total })}
			{#if done.faults > 0}
				· {done.faults === 1
					? m.inspection_with_faults_one()
					: m.inspection_with_faults({ count: done.faults })}
			{/if}
		</p>
		<p class="small">
			{look.passed
				? m.inspection_last_look_passed()
				: m.inspection_last_look({ date: formatQueueDate(look.on, language) })}
		</p>
	</header>

	<section aria-labelledby="inspection-rooms">
		<h2 id="inspection-rooms" tabindex="-1" bind:this={heading}>{m.inspection_rooms()}</h2>
		<div class="sheet">
			<ul>
				{#each rooms as one (one.id)}
					<RoomCard
						room={one}
						{sync}
						photos={shownPhotos}
						full={room <= 0}
						changedBy={one.updatedAt
							? m.viewing_changed_by({
									who: memberName(one.updatedBy),
									time: formatShortDateTime(one.updatedAt, data.timeZone)
								})
							: ''}
						{memberName}
						{problemText}
						onphoto={takePhoto}
						onopen={openPhoto}
						onremove={removeRoom}
					/>
				{/each}
			</ul>
			<form class="add" onsubmit={addRoom}>
				<label for="new-room">{m.inspection_add_room()}</label>
				<div class="add-line">
					<input
						id="new-room"
						type="text"
						autocomplete="off"
						maxlength={MAX_ROOM_NAME}
						aria-invalid={newRoomProblem ? 'true' : undefined}
						aria-describedby={newRoomProblem ? 'new-room-problem' : 'new-room-hint'}
						bind:value={newRoom}
						oninput={() => (newRoomProblem = null)}
					/>
					<button type="submit" class="secondary">{m.viewing_add()}</button>
				</div>
				<p class="small muted" id="new-room-hint">{m.inspection_add_room_hint()}</p>
				{#if newRoomProblem}
					<p id="new-room-problem" class="error small" role="alert">{newRoomProblem}</p>
				{/if}
			</form>
		</div>
	</section>

	<section aria-labelledby="inspection-meters">
		<h2 id="inspection-meters">{m.inspection_meters()}</h2>
		<div class="sheet fields">
			<p class="small muted">{m.inspection_meters_hint()}</p>
			{#each [...DETAIL_TEXTS, ...DETAIL_COUNTS] as field (field)}
				{@const problem = detailProblem(field)}
				{@const count = field === 'keys' || field === 'tags'}
				<label>
					{readingLabels[field]()}
					<input
						type="text"
						inputmode={count ? 'numeric' : 'decimal'}
						autocomplete="off"
						class:count
						maxlength={count ? 2 : MAX_READING}
						value={typed(field)}
						aria-invalid={problem ? 'true' : undefined}
						aria-describedby={problem ? `problem-${field}` : undefined}
						onfocus={() => (typing = { field, text: typed(field) })}
						oninput={(event) => {
							typing = { field, text: event.currentTarget.value };
							sync.setDetail(field, event.currentTarget.value);
						}}
						onblur={() => {
							typing = null;
							sync.send();
						}}
					/>
				</label>
				{#if problem}<p id="problem-{field}" class="error small" role="alert">{problem}</p>{/if}
			{/each}
		</div>
	</section>

	<section aria-labelledby="inspection-photos">
		<h2 id="inspection-photos">{m.inspection_other_photos()}</h2>
		<div class="sheet fields">
			<p class="small muted">{m.inspection_other_photos_hint()} {m.viewing_photo_hint()}</p>
			<div class="take">
				<button
					type="button"
					class="secondary"
					aria-disabled={room <= 0}
					onclick={() => takePhoto(null, 'camera')}
				>
					{m.viewing_photo_take()}
				</button>
				<button
					type="button"
					class="secondary"
					aria-disabled={room <= 0}
					onclick={() => takePhoto(null, 'library')}
				>
					{m.viewing_photo_choose()}
				</button>
			</div>
			{#if photos.full && !removed}
				<p class="error small" role="alert">
					{m.viewing_photo_full({ max: MAX_INSPECTION_PHOTOS })}
				</p>
			{:else if room <= 5}
				<p class="small">
					{m.viewing_photo_room({
						count: MAX_INSPECTION_PHOTOS - room,
						max: MAX_INSPECTION_PHOTOS
					})}
				</p>
			{/if}
			<PhotoGrid photos={otherPhotos} all={shownPhotos} latest onopen={openPhoto} />
		</div>
	</section>

	<Faults
		{faults}
		{rooms}
		{sync}
		photos={shownPhotos}
		full={room <= 0}
		today={data.today}
		{problemText}
		onphoto={takePhoto}
		onopen={openPhoto}
		onremove={removeFault}
		onadded={() => (announced = m.inspection_fault_added())}
	/>

	{#if Object.keys(data.members).length > 1}
		<p class="small muted">{m.inspection_shared()}</p>
	{/if}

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
		title={m.inspection_title()}
		onremove={hidePhoto}
		{removed}
		onundo={undoRemove}
		onempty={() => heading?.focus({ preventScroll: true })}
	/>

	<!-- Always in reach: whether everything is saved. -->
	<p class="visually-hidden" role="status">{announced}</p>
	<div class="done-bar" bind:offsetHeight={barHeight}>
		<p class="small" class:warning={leaveBlocked || photoProblem || hasProblem || waiting}>
			{#if leaveBlocked}
				{leaveBlocked === 'offline' ? m.viewing_offline_leave() : m.viewing_leave_refused()}
			{:else if photoProblem}
				{photoProblem}
			{:else if hasProblem}
				{m.viewing_needs_fix()}
			{:else if waiting}
				{waiting}
				<button
					type="button"
					class="link tap"
					onclick={() => {
						sync.send();
						photos.send();
					}}
				>
					{m.viewing_retry()}
				</button>
			{:else if unsaved > 0}
				{sending}
			{:else}
				{m.viewing_all_saved()}
			{/if}
		</p>
		<a class="button" href={planUrl}>{m.inspection_done()}</a>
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
		<span class="undo-text">{m.viewing_photo_removed()}</span>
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
	.inspection {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
		overflow-wrap: break-word;
	}

	header > * {
		margin: 0;
	}

	header p {
		margin-top: 0.35rem;
	}

	.home {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.date {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.75rem;
		margin-top: 0.5rem;
	}

	.date input {
		width: auto;
		min-height: 2.75rem;
	}

	.progress {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	h2 {
		margin: 0 0 0.4rem;
	}

	h2:focus {
		outline: none;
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

	.fields {
		display: grid;
		gap: 0.6rem;
		padding: 0.75rem;
	}

	.fields p {
		margin: 0;
	}

	.fields label {
		display: grid;
		gap: 0.25rem;
		max-width: 20rem;
	}

	.fields input {
		min-height: 2.75rem;
	}

	.fields input.count {
		max-width: 6rem;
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
		flex: 1 1 8rem;
		min-width: 0;
		margin: 0;
	}

	.done-bar .warning {
		flex-basis: 100%;
		padding-block: 0.3rem;
	}

	.done-bar .button {
		min-height: 2.75rem;
		margin-left: auto;
	}

	@media (max-height: 24em) {
		.done-bar {
			position: static;
		}
	}

	@media (min-width: 48rem) {
		.done-bar {
			margin-inline: 0;
			border-inline: 1px solid var(--color-keyline);
		}
	}
</style>
