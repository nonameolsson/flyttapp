<script lang="ts">
	// The boxes of a moving plan (issue #354, spec 7.19): a list to search in, and
	// one box at a time (BoxCard.svelte) when the address names one, which the code
	// on a label also does. Saves by itself (box-sync.svelte.ts) and keeps photos
	// on the phone until the server has them.
	import { flushSync, onMount, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import {
		BOX_MARKS,
		keptBoxesKey,
		labelRange,
		labelWaits,
		markLabel,
		MAX_BOX_PHOTOS,
		MAX_BOXES,
		openBox,
		searchBoxes,
		shownBoxes,
		withRooms,
		type BoxPhoto,
		type BoxProblem
	} from '#lib/moving-boxes.ts';
	import { sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import { PhotoQueue } from '#lib/viewing/photo-queue.svelte.ts';
	import { focusPhoto, Removal } from '#lib/viewing/removal.svelte.ts';
	import SaveBar from '#lib/viewing/SaveBar.svelte';
	import UndoSlip from '#lib/viewing/UndoSlip.svelte';
	import BoxCard from './BoxCard.svelte';
	import { BoxSync } from './box-sync.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const listingId = untrack(() => data.listing.id);
	const here = resolve('/(app)/listings/[id]/move/boxes', { id: listingId });
	const planUrl = resolve('/(app)/listings/[id]/move', { id: listingId });
	const labelsUrl = resolve('/(app)/listings/[id]/move/boxes/labels.pdf', { id: listingId });
	const sync = untrack(
		() => new BoxSync({ url: here, key: keptBoxesKey(data.userId, listingId), state: data.boxes })
	);
	const photoUrl = (photo: string) =>
		resolve('/(app)/listings/[id]/move/boxes/photos/[photo]', { id: listingId, photo });
	const photos = untrack(
		() =>
			new PhotoQueue<BoxPhoto>({
				userId: data.userId,
				listingId,
				scope: 'boxes',
				url: photoUrl,
				onsaved: (photo) => sync.photoSaved(photo),
				resolveItem: sync.resolvePhotoItem
			})
	);
	onMount(sync.start);
	onMount(photos.start);

	let boxes = $derived(shownBoxes(sync.boxes, sync.pending));
	let asked = $derived(page.url.searchParams.get('box'));
	let box = $derived(openBox(boxes, asked));
	/** Rooms a member wrote for one box can be chosen for the next. */
	let rooms = $derived(
		withRooms(
			data.roomChoices.rooms,
			boxes.map((one) => one.room)
		)
	);

	/** By number when a label was scanned. */
	let missingTitle = $derived(
		asked && /^\d{1,3}$/.test(asked)
			? m.boxes_missing_number({ number: asked })
			: m.boxes_missing_title()
	);

	let query = $state('');
	let found = $derived(searchBoxes(boxes, query));
	let searching = $derived(query.trim() !== '');

	const problemText: Record<BoxProblem, () => string> = {
		invalid: () => m.viewing_invalid(),
		personnummer: () => m.viewing_personnummer(),
		full: () => m.boxes_problem_full()
	};
	const memberName = (id: string | null) => (id && data.members[id]) || m.member_unknown();
	const boxCount = (count: number) =>
		count === 1 ? m.boxes_count_one() : m.boxes_count({ count });

	let announced = $state('');
	let root = $state<HTMLElement>();
	let titleOfList = $state<HTMLElement>();

	// Opening and leaving a box only changes the address, so it works without a
	// connection. The focus follows: to the box's number, and back to its row.
	const boxUrl = (id: string) => `${here}?box=${id}`;
	let lastOpen: string | null = null;
	const focusTitle = () => document.getElementById('box-title')?.focus({ preventScroll: true });
	/** The address names a box that is not here: an old label, or removed on the other phone. */
	let missing = $derived(asked !== null && box === null);
	let removing = false;
	$effect(() => {
		// The card, and what had focus in it, is gone: say what happened.
		if (missing && !removing) focusTitle();
	});
	afterNavigate(({ type }) => {
		const left = lastOpen;
		lastOpen = box?.id ?? null;
		photoProblem = null;
		labelProblem = null;
		if (asked) focusTitle();
		else if (left && type !== 'enter')
			(document.getElementById(`box-${left}`) ?? titleOfList)?.focus({ preventScroll: true });
	});

	/** One tap: the box is there, with its number, before anything is written. */
	async function add() {
		// A double tap is one box.
		if (sameTap()) return;
		if (boxes.length >= MAX_BOXES) {
			tooMany = true;
			announced = m.boxes_full({ max: MAX_BOXES });
			return;
		}
		const id = sync.add();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
		await goto(boxUrl(id));
		const added = boxes.find((one) => one.id === id);
		if (added) announced = m.boxes_added({ number: added.number });
	}
	let tooMany = $state(false);
	$effect(() => {
		if (boxes.length < MAX_BOXES) tooMany = false;
	});

	async function remove() {
		if (!box) return;
		const { id, number, contents } = box;
		const own = shownPhotos.filter((photo) => photo.item === id);
		if ((contents || own.length > 0) && !confirm(m.boxes_remove_confirm({ number }))) return;
		removal.settle();
		for (const photo of photos.waiting) if (photo.item === id) void photos.remove(photo.id);
		removing = true;
		sync.remove(id);
		await goto(here, { replaceState: true });
		removing = false;
		announced = m.boxes_removed({ number });
	}

	let renumbered = $derived(
		boxes.flatMap(({ id, number }) => {
			const from = sync.pending.renumbered[id];
			return from === undefined ? [] : [{ id, from, to: number }];
		})
	);

	// Photos

	/** On the server first, then what this phone still has to send. */
	let shownPhotos = $derived.by<GridPhoto[]>(() => {
		const badge =
			photos.failed || photos.full ? m.viewing_not_saved() : m.viewing_photo_on_its_way();
		return [
			...sync.photos.map(({ id, box_id, taken_at, uploaded_by }) => ({
				id,
				item: box_id,
				src: photos.local[id]?.photo ?? photoUrl(id),
				small: photos.local[id]?.small ?? `${photoUrl(id)}?size=small`,
				caption: m.viewing_changed_by({
					who: memberName(uploaded_by),
					time: formatShortDateTime(taken_at, data.timeZone)
				})
			})),
			...photos.waiting
				.filter(({ id }) => !sync.photos.some((photo) => photo.id === id))
				.map(({ id, item }) => ({
					id,
					item,
					src: photos.local[id].photo,
					small: photos.local[id].small,
					caption: badge,
					badge
				}))
		].filter(({ id }) => !photos.hidden.includes(id));
	});
	let boxPhotos = $derived(box ? shownPhotos.filter((photo) => photo.item === box.id) : []);
	let photosPerBox = $derived.by(() => {
		const count: Record<string, number> = {};
		for (const { item } of shownPhotos) if (item) count[item] = (count[item] ?? 0) + 1;
		return count;
	});

	let photoProblem = $state<string | null>(null);
	let camera = $state<HTMLInputElement>();
	let library = $state<HTMLInputElement>();
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	let target: string | null = null;

	/** How many more photos the plan takes. */
	let space = $derived(MAX_BOX_PHOTOS - shownPhotos.length - photos.preparing);

	/** Opens the camera, or the library, for the open box; only within a tap. */
	function takePhoto(from: 'camera' | 'library') {
		if (space <= 0) {
			photoProblem = announced = m.viewing_photo_no_room({ max: MAX_BOX_PHOTOS });
			return;
		}
		target = box?.id ?? null;
		(from === 'camera' ? camera : library)?.click();
	}

	const photoCount = (count: number) =>
		count === 1 ? m.viewing_count_photos_one() : m.viewing_count_photos({ count });

	async function addPhotos(input: HTMLInputElement) {
		const chosen = [...(input.files ?? [])];
		// Emptied, so the same photo can be chosen again.
		input.value = '';
		photoProblem = null;
		if (chosen.length === 0 || !target) return;
		// A photo just removed makes room on the server too.
		removal.settle();
		const files = chosen.slice(0, Math.max(0, space));
		const leftOut = chosen.length - files.length;
		announced = m.viewing_photo_preparing();
		const unreadable = await photos.add(files, target);
		if (unreadable > 0) photoProblem = m.viewing_photo_unreadable();
		else if (leftOut > 0)
			photoProblem = m.viewing_photo_left_out({
				count: photoCount(leftOut),
				max: MAX_BOX_PHOTOS
			});
		const count = files.length - unreadable;
		const total = boxPhotos.length;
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

	const removal = new Removal<string>((id) =>
		photos.removeHidden(id, (gone) => sync.photoRemoved(gone))
	);

	function hidePhoto(id: string) {
		photos.hide(id);
		removal.start(id);
		photoProblem = null;
	}

	function undoRemove() {
		const id = removal.take();
		if (id) photos.restore(id);
	}

	/** The same from the slip, which goes away with its button. */
	function undoFromSlip() {
		const id = removal.what;
		undoRemove();
		if (id === null) return;
		flushSync();
		focusPhoto(root, id, document.getElementById('box-title') ?? titleOfList);
	}

	// Labels, made from what is saved

	let labelsFrom = $state('');
	let labelsTo = $state('');
	let labelProblem = $state<string | null>(null);
	let labelSaving = $state(false);
	let numbers = $derived(sync.boxes.map((one) => one.number));

	/** Opens the labels of one box or of a range, once what they say is saved. */
	async function openLabels(
		event: MouseEvent & { currentTarget?: EventTarget | null },
		which: { id: string } | { from: string; to: string }
	) {
		labelProblem = null;
		const link = event.currentTarget as HTMLAnchorElement;
		const one = 'id' in which ? which.id : undefined;
		if (!navigator.onLine) {
			// The link would only give an empty window.
			labelProblem = m.boxes_labels_offline();
		} else if ('from' in which) {
			const { from, to } = labelRange({ get: (name) => which[name as 'from' | 'to'] });
			if (!boxes.some(({ number }) => number >= from && number <= to))
				labelProblem = m.boxes_labels_none();
		}
		if (labelProblem) {
			announced = labelProblem;
			event.preventDefault();
			return;
		}
		if (!labelWaits(sync.pending, one)) return;

		event.preventDefault();
		if (labelSaving) return;
		labelSaving = true;
		announced = m.boxes_labels_saving();
		await sync.settled();
		labelSaving = false;
		if (labelWaits(sync.pending, one)) labelProblem = m.boxes_labels_unsaved();
		// A browser may refuse a new window this long after the tap.
		else if (!window.open(link.href, '_blank')) labelProblem = m.boxes_labels_again();
		if (labelProblem) announced = labelProblem;
	}

	// Saving and leaving

	let unsaved = $derived(sync.count + photos.count);
	let hasProblem = $derived(boxes.some((one) => one.problem || one.theirs));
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
		labelProblem = null;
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
		// Between the boxes nothing is left behind.
		if (navigation.willUnload || navigation.to?.url.pathname === here) return;
		// Without a connection another page would replace this one with "offline".
		if (!navigator.onLine) {
			navigation.cancel();
			leaveBlocked = 'offline';
			announced = m.viewing_offline_leave();
			return;
		}
		// What cannot be saved is lost with the page: say so once.
		if (leaveBlocked !== 'refused' && hasProblem) {
			navigation.cancel();
			leaveBlocked = 'refused';
			announced = m.viewing_leave_refused();
			root?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
		}
	});

	let barHeight = $state(0);
</script>

<svelte:head>
	<title>
		{box ? m.boxes_number({ number: box.number }) : missing ? missingTitle : m.boxes_title()} · {listingName(
			data.listing
		)} ·
		{m.app_name()}
	</title>
</svelte:head>

<svelte:window ononline={() => (leaveBlocked = labelProblem = null)} onpagehide={removal.settle} />

<div class="boxes" data-sveltekit-preload-data="false" bind:this={root}>
	<header>
		<p class="back"><a class="tap" href={planUrl}>← {m.move_title()}</a></p>
		<h1 tabindex="-1" bind:this={titleOfList}>{m.boxes_title()}</h1>
		<p class="home">{listingName(data.listing)}</p>
	</header>

	<!-- A wrong number on a box is found first when it is opened in the wrong room. -->
	{#each renumbered as { id, from, to } (id)}
		<div class="warning renumbered" role="alert">
			<p>{m.boxes_renumbered({ from, to })}</p>
			<button type="button" class="secondary" onclick={() => sync.numberChanged(id)}>
				{m.boxes_renumbered_done({ to })}
			</button>
		</div>
	{/each}

	{#if asked}
		<p class="all"><a class="tap" href={here}>← {m.boxes_all()}</a></p>
		{#if box}
			{#key box.id}
				<BoxCard
					{box}
					{sync}
					{listingId}
					{rooms}
					fromPlan={data.roomChoices.fromPlan}
					photos={boxPhotos}
					full={space <= 0}
					changedBy={box.updatedAt
						? m.viewing_changed_by({
								who: memberName(box.updatedBy),
								time: formatShortDateTime(box.updatedAt, data.timeZone)
							})
						: ''}
					{memberName}
					{problemText}
					onphoto={takePhoto}
					onopen={(id: string, opener: HTMLElement) => stage?.open(id, opener)}
					onremove={remove}
					onlabel={(event: MouseEvent) => openLabels(event, { id: box.id })}
				/>
			{/key}
		{:else}
			<h2 id="box-title" tabindex="-1">{missingTitle}</h2>
			<p class="intro">{m.boxes_missing()}</p>
		{/if}
	{:else}
		{#if boxes.length === 0}
			<p class="intro">{m.boxes_intro()}</p>
			<p class="intro">{m.boxes_new_hint()}</p>
		{:else}
			<form
				role="search"
				class="search"
				onsubmit={(event) => {
					event.preventDefault();
					// The first one found: a box's own number and Enter opens it.
					// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
					if (searching && found.length > 0) void goto(boxUrl(found[0].id));
				}}
			>
				<label for="box-search">{m.boxes_search()}</label>
				<input
					id="box-search"
					type="search"
					autocomplete="off"
					enterkeyhint="search"
					aria-describedby="box-search-hint"
					bind:value={query}
				/>
				<p id="box-search-hint" class="small muted">{m.boxes_search_hint()}</p>
			</form>
			<div class="found">
				<p class="count" role="status">
					{#if !searching}
						{boxCount(boxes.length)}
					{:else if found.length === 0}
						{m.boxes_found_none({ query: query.trim() })}
					{:else}
						{found.length === 1 ? m.boxes_found_one() : m.boxes_found({ count: found.length })}
					{/if}
				</p>
				<!-- They are below the boxes, which can be many. -->
				<a class="tap" href="#box-labels">{m.boxes_labels_title()}</a>
			</div>
			{#if found.length > 0}
				<ul>
					{#each found as one (one.id)}
						{@const pictures = photosPerBox[one.id] ?? 0}
						<li>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here` -->
							<a id="box-{one.id}" href={boxUrl(one.id)}>
								<span class="number">
									<span class="visually-hidden">{m.boxes_number({ number: one.number })}</span>
									<span aria-hidden="true">{one.number}</span>
								</span>
								<span class="about">
									<span class="room" class:muted={!one.room}>{one.room ?? m.boxes_no_room()}</span>
									<span class="held small" class:muted={!one.contents}>
										{one.contents || m.boxes_empty_box()}
									</span>
									<span class="tags small">
										{#each BOX_MARKS.filter((mark) => one[mark]) as mark (mark)}
											<span class="badge">{markLabel[mark]()}</span>
										{/each}
										{#if pictures > 0}
											<span class="muted">
												{pictures === 1
													? m.boxes_photo_count_one()
													: m.boxes_photo_count({ count: pictures })}
											</span>
										{/if}
										{#if one.unsaved}
											<span class="badge muted">{m.viewing_not_saved()}</span>
										{/if}
									</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			{/if}

			<section class="labels" aria-labelledby="box-labels">
				<h2 id="box-labels" tabindex="-1">{m.boxes_labels_title()}</h2>
				<p class="small muted">{m.boxes_labels_intro()}</p>
				<div class="range">
					<label>
						{m.boxes_labels_from()}
						<input
							type="text"
							inputmode="numeric"
							autocomplete="off"
							maxlength="3"
							placeholder={String(numbers[0] ?? 1)}
							bind:value={labelsFrom}
						/>
					</label>
					<label>
						{m.boxes_labels_to()}
						<input
							type="text"
							inputmode="numeric"
							autocomplete="off"
							maxlength="3"
							placeholder={String(numbers.at(-1) ?? 1)}
							bind:value={labelsTo}
						/>
					</label>
				</div>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `labelsUrl` -->
				<a
					class="button secondary"
					href="{labelsUrl}?from={encodeURIComponent(labelsFrom)}&to={encodeURIComponent(labelsTo)}"
					target="_blank"
					rel="external"
					onclick={(event) => openLabels(event, { from: labelsFrom, to: labelsTo })}
				>
					{m.boxes_labels_open()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</section>
		{/if}
		{#if Object.keys(data.members).length > 1}
			<p class="small muted">{m.boxes_shared()}</p>
		{/if}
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
		photos={boxPhotos}
		title={box ? m.boxes_number({ number: box.number }) : m.boxes_title()}
		onremove={hidePhoto}
		removed={removal.what}
		onundo={undoRemove}
		onempty={() => document.getElementById('box-title')?.focus({ preventScroll: true })}
	/>

	<!-- Always in reach: the next box, and whether everything is saved. -->
	<p class="visually-hidden" role="status">{announced}</p>
	<SaveBar
		bind:height={barHeight}
		warning={!!(leaveBlocked || labelProblem || photoProblem || tooMany || hasProblem || waiting)}
	>
		{#snippet message()}
			{#if leaveBlocked}
				{leaveBlocked === 'offline' ? m.viewing_offline_leave() : m.viewing_leave_refused()}
			{:else if labelProblem}
				{labelProblem}
			{:else if labelSaving}
				{m.boxes_labels_saving()}
			{:else if photoProblem}
				{photoProblem}
			{:else if tooMany}
				{m.boxes_full({ max: MAX_BOXES })}
			{:else if photos.full && removal.what === null}
				{m.viewing_photo_full({ max: MAX_BOX_PHOTOS })}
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
			{:else if boxes.length > 0}
				{m.viewing_all_saved()}
			{/if}
		{/snippet}
		<button type="button" class="new" onclick={add}>{m.boxes_new()}</button>
	</SaveBar>
</div>

<UndoSlip {removal} text={() => m.viewing_photo_removed()} onundo={undoFromSlip} {barHeight} />

<style>
	.boxes {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		overflow-wrap: break-word;
	}

	header > *,
	h2,
	.all,
	.count,
	.intro {
		margin: 0;
	}

	.intro {
		max-width: 40rem;
	}

	.home {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.renumbered {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.renumbered p {
		flex: 1 1 14rem;
		margin: 0;
		font-weight: 700;
	}

	.renumbered button,
	.new {
		min-height: 2.75rem;
	}

	.new {
		margin-left: auto;
	}

	.search {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	.search input {
		width: 100%;
		min-height: 2.75rem;
	}

	.search p {
		margin: 0;
	}

	.found {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 1rem;
	}

	.count {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	li {
		margin: 0;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	li a {
		display: grid;
		grid-template-columns: 3.75rem minmax(0, 1fr);
		gap: 0.75rem;
		align-items: start;
		padding: 0.6rem 0.75rem;
		min-height: 2.75rem;
		color: var(--color-text);
		text-decoration: none;
	}

	@media (hover: hover) {
		li a:hover .room {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}

	.number {
		font-family: var(--font-carbon);
		font-size: 1.9rem;
		font-weight: 700;
		line-height: 1.05;
		color: var(--color-carbon);
	}

	.about {
		display: grid;
		gap: 0.15rem;
	}

	.room {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.held {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow-wrap: anywhere;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.5rem;
	}

	.tags:empty {
		display: none;
	}

	.labels {
		display: grid;
		justify-items: start;
		gap: 0.6rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.labels > * {
		margin: 0;
	}

	.range {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
	}

	.range input {
		width: 6rem;
		min-height: 2.75rem;
	}
</style>
