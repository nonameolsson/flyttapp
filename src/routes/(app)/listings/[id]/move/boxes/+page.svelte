<script lang="ts">
	// The boxes of a moving plan (issue #354, spec 7.19): a list to search in, and
	// one box at a time (BoxCard.svelte) when the address names one, which the code
	// on a label also does. Saves by itself (box-sync.svelte.ts) and keeps photos
	// on the phone until the server has them.
	import { flushSync, onMount, tick, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatShortDateTime, listingName } from '#lib/listings/labels.ts';
	import {
		ENDS,
		isEnd,
		readCode,
		roomNamed,
		roomsInUse,
		shownTicks,
		ticksOffered,
		type End,
		type Tape,
		type Ticks
	} from '#lib/moving-day.ts';
	import {
		AHEAD,
		BOX_MARKS,
		isBoxNumber,
		keptBoxesKey,
		labelsWanted,
		labelWaits,
		markLabel,
		matchParts,
		MAX_AHEAD,
		MAX_BOX_PHOTOS,
		MAX_BOXES,
		nextNumber,
		numbersAhead,
		numberRanges,
		openBox,
		openedLabelsKey,
		parseOpenedLabels,
		roomBefore,
		searchBoxes,
		shownBoxes,
		withRooms,
		type BoxPhoto,
		type BoxProblem,
		type ShownBox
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
	import Scanner, { type ScanAnswer } from '#lib/scan/Scanner.svelte';
	import BoxCard from './BoxCard.svelte';
	import { BoxSync } from './box-sync.svelte.ts';
	import type { DayItem } from './day-item.ts';
	import DayView from './DayView.svelte';
	import RoomTapes from './RoomTapes.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const listingId = untrack(() => data.listing.id);
	const here = resolve('/(app)/listings/[id]/move/boxes', { id: listingId });
	const planUrl = resolve('/(app)/listings/[id]/move', { id: listingId });
	const labelsUrl = resolve('/(app)/listings/[id]/move/boxes/labels.pdf', { id: listingId });
	const signsUrl = resolve('/(app)/listings/[id]/move/boxes/signs.pdf', { id: listingId });
	const listUrl = resolve('/(app)/listings/[id]/move/boxes/list.pdf', { id: listingId });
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

	/** What was just removed, a box or a photo's id, with its undo. */
	const removal = new Removal<ShownBox | string>((what) => {
		if (typeof what === 'string')
			return photos.removeHidden(what, (gone) => sync.photoRemoved(gone));
		for (const photo of photos.waiting) if (photo.item === what.id) void photos.remove(photo.id);
		sync.remove(what.id);
	});
	let removedBox = $derived(typeof removal.what === 'string' ? null : removal.what);
	let removedPhoto = $derived(typeof removal.what === 'string' ? removal.what : null);

	let boxes = $derived(
		shownBoxes(sync.boxes, sync.pending).filter(({ id }) => id !== removedBox?.id)
	);
	let asked = $derived(page.url.searchParams.get('box'));
	let box = $derived(openBox(boxes, asked));
	/** Rooms a member wrote for one box can be chosen for the next. */
	let rooms = $derived(
		withRooms(
			data.roomChoices.rooms,
			boxes.map((one) => one.room)
		)
	);

	/** The rooms' letters, with the tape as this phone shows it. */
	let letters = $derived(
		sync.rooms.map((room) => {
			const change = sync.pending.quick[`tape:${room.id}`];
			return change?.type === 'tape' ? { ...room, tape: change.tape } : room;
		})
	);
	const letterOf = (room: string | null) => roomNamed(letters, room)?.letter ?? null;

	/** By number when a label was scanned. */
	let missingTitle = $derived(
		asked && /^\d{1,3}$/.test(asked)
			? m.boxes_missing_number({ number: asked })
			: m.boxes_missing_title()
	);

	/** A number without a box, as on a label printed in advance, that a box can be made for. */
	const freeNumber = (typed: string | null) =>
		typed && /^\d{1,3}$/.test(typed.trim()) && isBoxNumber(Number(typed)) ? Number(typed) : null;
	let missingNumber = $derived(freeNumber(asked));

	let query = $state('');
	let found = $derived(searchBoxes(boxes, query));
	let searching = $derived(query.trim() !== '');
	/** Where a thing may be when the search finds nothing. */
	let unwritten = $derived(boxes.filter((one) => !one.contents.trim()));

	function clearSearch() {
		query = '';
		document.getElementById('box-search')?.focus();
	}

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
		else if (day) document.getElementById('day-title')?.focus({ preventScroll: true });
		else if (left && type !== 'enter') focusRow(left, type === 'popstate' ? 'nearest' : 'center');
	});
	/** Back in the list where the box is, not at its top. */
	function focusRow(id: string, block: ScrollLogicalPosition) {
		const row = document.getElementById(`box-${id}`);
		row?.scrollIntoView({ block });
		(row ?? titleOfList)?.focus({ preventScroll: true });
	}

	/** One tap: the box is there, with its number, before anything is written. */
	async function add(number?: number) {
		// A double tap is one box.
		if (sameTap()) return;
		// A box just removed makes room on the server too.
		if (boxes.length >= MAX_BOXES - 1) removal.settle();
		if (boxes.length >= MAX_BOXES) {
			tooMany = true;
			announced = m.boxes_full({ max: MAX_BOXES });
			return;
		}
		const id = sync.add(number);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
		await goto(boxUrl(id));
		const added = boxes.find((one) => one.id === id);
		if (added) announced = m.boxes_added({ number: added.number });
	}

	// Moving day

	/** Which end the member is at, in the address: `?day=`. */
	let day = $derived.by(() => {
		const end = page.url.searchParams.get('day');
		return asked === null && isEnd(end) ? end : null;
	});
	let boxItems = $derived(
		boxes.map((one): DayItem => ({
			what: 'box',
			id: one.id,
			name: m.boxes_number({ number: one.number }),
			number: one.number,
			room: one.room,
			letter: letterOf(one.room),
			marks: BOX_MARKS.filter((mark) => one[mark]).map((mark) => markLabel[mark]()),
			ticks: one.ticks
		}))
	);
	let pieceItems = $derived(
		sync.pieces.map((piece): DayItem => ({
			what: 'piece',
			id: piece.id,
			name: piece.name,
			number: null,
			room: null,
			letter: null,
			marks: [],
			ticks: shownTicks(piece, sync.pending.quick, 'piece', piece.id)
		}))
	);
	const stamp = ({ at, by }: NonNullable<Ticks[End]>) =>
		m.boxes_day_by({ time: formatShortDateTime(at, data.timeZone), who: memberName(by) });

	type Ticked = { item: DayItem; end: End; said: string };
	/** The last tick, or tick taken back, with its undo. Already saved, so nothing waits for it. */
	const ticked = new Removal<Ticked>(() => {});
	const itemNow = ({ what, id }: DayItem) =>
		(what === 'box' ? boxItems : pieceItems).find((item) => item.id === id);

	const tickSaid = (what: string, end: End, on: boolean) =>
		!on
			? m.boxes_unticked({ what })
			: end === 'out'
				? m.boxes_ticked_out({ what })
				: m.boxes_ticked_in({ what });

	/** Ticks something off at this end, or takes the tick back. Says what it did. */
	function setTick(item: DayItem, end: End, on: boolean): string {
		removal.settle();
		sync.setTick(item.what, item.id, end, on, item.ticks);
		const said = tickSaid(item.name, end, on);
		ticked.start({ item, end, said });
		announced = said;
		return said;
	}

	let lastTap = { id: '', at: 0 };
	function tapTick(item: DayItem, end: End) {
		// The second half of a double tap would take the tick back.
		const now = performance.now();
		if (lastTap.id === item.id && now - lastTap.at < 500) return;
		lastTap = { id: item.id, at: now };
		setTick(item, end, !item.ticks[end]);
	}

	/** Back to the ticks there were before this one, as the slip or the scanner asks. */
	function undoTick({ item, end }: Ticked): string {
		ticked.take();
		const before = item.ticks;
		for (const each of ENDS) {
			const now = itemNow(item)?.ticks;
			if (!now || Boolean(now[each]) === Boolean(before[each])) continue;
			sync.setTick(item.what, item.id, each, Boolean(before[each]), now, before[each]?.at);
		}
		lastTap = { id: '', at: 0 };
		announced = tickSaid(item.name, end, Boolean(before[end]));
		return announced;
	}

	function undoTickFromSlip() {
		const last = ticked.what;
		if (!last) return;
		undoTick(last);
		flushSync();
		const row = document.getElementById(`day-${last.item.id}`);
		(row ?? document.getElementById('box-title') ?? titleOfList)?.focus({ preventScroll: true });
	}

	let boxTicks = $derived(
		box &&
			ticksOffered(
				data.moveOn,
				new Date().toLocaleDateString('sv-SE', { timeZone: data.timeZone }),
				[...boxItems, ...pieceItems]
			)
			? {
					stamp,
					ontick: (end: End, on: boolean) => {
						const item = boxItems.find((one) => one.id === box?.id);
						if (item) setTick(item, end, on);
					}
				}
			: null
	);

	/** Ticks this phone has not been able to send: the other member cannot see them. */
	let unsentTicks = $derived(
		Object.values(sync.pending.quick).filter((change) => change.type === 'tick').length
	);

	// Scanning

	let scanner = $state<{ open: () => Promise<void> }>();

	function scanned(number: number): ScanAnswer {
		const found = boxItems.find((item) => item.number === number);
		if (day) {
			if (!found) return { ok: false, text: m.boxes_scan_no_box({ number }) };
			if (found.ticks[day]) return { ok: true, text: m.boxes_ticked_already({ what: found.name }) };
			const text = setTick(found, day, true);
			const done = { item: found, end: day, said: text };
			return { ok: true, text, undo: () => undoTick(done) };
		}
		// A number without a box has a page that offers to make it.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
		void goto(boxUrl(found?.id ?? String(number)));
		return { ok: true, text: m.boxes_number({ number }), close: true };
	}

	function readLabel(text: string): ScanAnswer {
		const code = readCode(text, listingId);
		if (code === 'other') return { ok: false, text: m.boxes_scan_other() };
		if (code === 'other_move') return { ok: false, text: m.boxes_scan_other_move() };
		return scanned(code.number);
	}

	function typedNumber(typed: string): ScanAnswer {
		const number = freeNumber(typed);
		return number === null
			? { ok: false, text: m.boxes_scan_no_box({ number: typed }) }
			: scanned(number);
	}

	let tooMany = $state(false);
	$effect(() => {
		if (boxes.length < MAX_BOXES) tooMany = false;
	});

	async function remove() {
		if (!box) return;
		const { number } = box;
		removing = true;
		removal.start(box);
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

	let lost = $derived(Object.entries(sync.pending.lost));

	async function makeAgain(id: string) {
		sync.makeAgain(id);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
		if (box?.id !== id) await goto(boxUrl(id));
		focusTitle();
	}

	function showLost() {
		const title = document.getElementById('box-lost-0');
		title?.scrollIntoView({ block: 'center' });
		title?.focus({ preventScroll: true });
	}

	function throwAway(id: string) {
		sync.throwAway(id);
		flushSync();
		(document.getElementById('box-title') ?? titleOfList)?.focus();
	}

	/** Said once each, however far down the page the member is. */
	$effect(() => {
		const [text] = lost;
		const [moved] = renumbered;
		if (text) announced = m.boxes_lost_bar({ number: text[1].number });
		else if (moved) announced = m.boxes_renumbered({ from: moved.from, to: moved.to });
	});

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

	function hidePhoto(id: string) {
		photos.hide(id);
		removal.start(id);
		photoProblem = null;
	}

	function undoRemove() {
		const last = removal.take();
		if (typeof last === 'string') photos.restore(last);
		return last;
	}

	/** The same from the slip, which goes away with its button. */
	function undoFromSlip() {
		const last = undoRemove();
		if (last === null) return;
		flushSync();
		if (typeof last !== 'string') {
			announced = m.boxes_number({ number: last.number });
			if (asked) focusTitle();
			else focusRow(last.id, 'center');
		} else focusPhoto(root, last, document.getElementById('box-title') ?? titleOfList);
	}

	// Labels, made from what is saved

	let labelsFrom = $state('');
	let labelsTo = $state('');
	let labelProblem = $state<string | null>(null);
	let labelSaving = $state(false);
	let labelsWrong = $state<'from' | 'to' | null>(null);
	let numbers = $derived(boxes.map((one) => one.number));

	/** The labels opened on this device: the others are offered first. */
	const openedKey = openedLabelsKey(
		untrack(() => data.userId),
		listingId
	);
	let opened = $state.raw<number[]>([]);
	onMount(() => {
		try {
			opened = parseOpenedLabels(localStorage.getItem(openedKey));
		} catch {
			// Storage is off: all labels are offered, as the first time.
		}
	});
	let unopened = $derived(numbers.filter((number) => !opened.includes(number)));
	let someNew = $derived(unopened.length > 0 && unopened.length < numbers.length);

	function rememberOpened(shown: number[]) {
		opened = [...new Set([...opened, ...shown])];
		try {
			localStorage.setItem(openedKey, JSON.stringify(opened));
		} catch {
			// Storage is off or full: known until the page is left.
		}
		// The button for the new ones goes away with them.
		flushSync();
		if (document.activeElement === document.body) document.getElementById('box-labels')?.focus();
	}

	/** Opens the labels of one box or of a range, once what they say is saved. */
	async function openLabels(
		event: MouseEvent & { currentTarget?: EventTarget | null },
		which:
			| { id: string }
			| { from: string; to: string }
			| { numbers: string }
			/** Another paper about all boxes: no label counts as opened. */
			| { paper: string }
	) {
		labelProblem = null;
		const link = event.currentTarget as HTMLAnchorElement;
		const one = 'id' in which ? which.id : undefined;
		// A box just removed gets no label.
		if (removedBox) removal.settle();
		const paper = 'paper' in which;
		const query: Record<string, string> = which;
		const asks = labelsWanted({ get: (name) => query[name] ?? null });
		if (!one && 'wrong' in asks) {
			event.preventDefault();
			labelsWrong = asks.wrong;
			document.getElementById(`labels-${asks.wrong}`)?.focus();
			return;
		}
		const chosen = () =>
			boxes
				.filter((each) => (one ? each.id === one : 'wanted' in asks && asks.wanted(each.number)))
				.map((each) => each.number);
		if (!navigator.onLine) {
			// The link would only give an empty window.
			labelProblem = m.boxes_labels_offline();
		} else if (!paper && chosen().length === 0) labelProblem = m.boxes_labels_none();
		if (labelProblem) {
			announced = labelProblem;
			event.preventDefault();
			return;
		}
		if (!labelWaits(sync.pending, one)) {
			// After the tap has opened the link, which may then go away.
			if (!paper) setTimeout(() => rememberOpened(chosen()));
			return;
		}

		event.preventDefault();
		if (labelSaving) return;
		labelSaving = true;
		announced = m.boxes_labels_saving();
		await sync.settled();
		labelSaving = false;
		// The link names a number, which saving can have changed.
		await tick();
		if (labelWaits(sync.pending, one)) labelProblem = m.boxes_labels_unsaved();
		// A browser may refuse a new window this long after the tap.
		else if (!window.open(link.href, '_blank')) labelProblem = m.boxes_labels_again();
		else if (!paper) rememberOpened(chosen());
		if (labelProblem) announced = labelProblem;
	}

	/** Two labels per box, on two of its sides, unless the member wants one. */
	let single = $state(false);
	let copies = $derived(single ? '&copies=1' : '');

	/** Labels printed before there are boxes. */
	let aheadOpen = $state(untrack(() => boxes.length === 0));
	let aheadCount = $state(String(AHEAD));
	let aheadFrom = $state<string>();
	let aheadStart = $derived(aheadFrom ?? String(nextNumber(boxes)));
	let aheadProblem = $state<string | null>(null);

	function openAhead(event: MouseEvent) {
		const numbers = numbersAhead(aheadStart, aheadCount, boxes);
		aheadProblem = !numbers
			? m.boxes_ahead_wrong({ max: MAX_AHEAD })
			: numbers.length === 0
				? m.boxes_ahead_none()
				: null;
		if (!aheadProblem) return openLabels(event, { paper: 'ahead' });
		event.preventDefault();
		document.getElementById('ahead-count')?.focus();
	}

	// Saving and leaving

	let unsaved = $derived(sync.count + photos.count);
	let stuck = $derived(boxes.find((one) => one.problem || one.theirs));
	let hasProblem = $derived(stuck !== undefined);
	/** What waits, for the bar and for a screen reader. */
	let waiting = $derived.by(() => {
		if (!(sync.failed && sync.count > 0) && !(photos.failed && photos.count > 0)) return null;
		if (day && unsentTicks > 0)
			return unsentTicks === 1
				? m.boxes_ticks_not_sent_one()
				: m.boxes_ticks_not_sent({ count: unsentTicks });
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
		{box
			? m.boxes_number({ number: box.number })
			: missing
				? missingTitle
				: day
					? m.boxes_day_title()
					: m.boxes_title()} · {listingName(data.listing)} ·
		{m.app_name()}
	</title>
</svelte:head>

<svelte:window ononline={() => (leaveBlocked = labelProblem = null)} onpagehide={removal.settle} />

{#snippet row(one: ShownBox)}
	{@const pictures = photosPerBox[one.id] ?? 0}
	<li>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here` -->
		<a id="box-{one.id}" href={boxUrl(one.id)}>
			<span class="number">
				<span class="visually-hidden">{m.boxes_number({ number: one.number })}</span>
				<span aria-hidden="true">{one.number}</span>
			</span>
			<span class="about">
				<span class="room" class:muted={!one.room}>
					{#if letterOf(one.room)}<span class="room-letter">{letterOf(one.room)}</span>{/if}
					{one.room ?? m.boxes_no_room()}
				</span>
				<span class="held small" class:muted={!one.contents}>
					{#if one.contents}
						{#each matchParts(one.contents, query) as part, i (i)}{#if part.hit}<mark>
									{part.text}
								</mark>{:else}{part.text}{/if}{/each}
					{:else}
						{m.boxes_empty_box()}
					{/if}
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
					{#if one.ticks.in}
						<span class="badge">{m.boxes_day_ticked_in()}</span>
					{:else if one.ticks.out}
						<span class="badge">{m.boxes_day_ticked_out()}</span>
					{/if}
					{#if one.unsaved}
						<span class="badge muted">{m.viewing_not_saved()}</span>
					{/if}
				</span>
			</span>
		</a>
	</li>
{/snippet}

{#snippet scan()}
	<button type="button" class="secondary scan" onclick={() => scanner?.open()}>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M7 12h10" />
		</svg>
		{m.boxes_scan()}
	</button>
{/snippet}

{#snippet ahead()}
	<details class="ahead" bind:open={aheadOpen}>
		<summary>{m.boxes_ahead_title()}</summary>
		<div class="ahead-form">
			<p class="small muted">{m.boxes_ahead_intro()}</p>
			<div class="range">
				<label>
					{m.boxes_ahead_count()}
					<input
						id="ahead-count"
						type="text"
						inputmode="numeric"
						autocomplete="off"
						maxlength="3"
						aria-invalid={aheadProblem ? 'true' : undefined}
						aria-describedby={aheadProblem ? 'ahead-problem' : undefined}
						oninput={() => (aheadProblem = null)}
						bind:value={aheadCount}
					/>
				</label>
				<label>
					{m.boxes_ahead_from()}
					<input
						type="text"
						inputmode="numeric"
						autocomplete="off"
						maxlength="3"
						aria-invalid={aheadProblem ? 'true' : undefined}
						aria-describedby={aheadProblem ? 'ahead-problem' : undefined}
						value={aheadStart}
						oninput={(event) => {
							aheadProblem = null;
							aheadFrom = event.currentTarget.value;
						}}
					/>
				</label>
			</div>
			{#if aheadProblem}
				<p id="ahead-problem" class="error small" role="alert">{aheadProblem}</p>
			{/if}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `labelsUrl` -->
			<a
				class="button secondary"
				href="{labelsUrl}?ahead={encodeURIComponent(aheadCount)}&start={encodeURIComponent(
					aheadStart
				)}{copies}"
				target="_blank"
				rel="external"
				onclick={openAhead}
			>
				{m.boxes_ahead_open()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	</details>
{/snippet}

<div class="boxes" data-sveltekit-preload-data="false" bind:this={root}>
	<header>
		<p class="back"><a class="tap" href={planUrl}>← {m.move_title()}</a></p>
		<h1 tabindex="-1" bind:this={titleOfList}>{m.boxes_title()}</h1>
		<p class="home">{listingName(data.listing)}</p>
	</header>

	<!-- Removed on the other phone while it was written in: the text goes only at a tap. -->
	{#each lost as [id, text], i (id)}
		<section class="warning lost" aria-labelledby="box-lost-{i}">
			<h2 id="box-lost-{i}" tabindex="-1">{m.boxes_lost_title({ number: text.number })}</h2>
			<p class="small">{m.boxes_lost_text()}</p>
			<p class="text">{text.contents}</p>
			<button type="button" class="secondary" onclick={() => makeAgain(id)}>
				{m.boxes_lost_again()}
			</button>
			<button type="button" class="link" onclick={() => throwAway(id)}>
				{m.boxes_lost_discard()}
			</button>
		</section>
	{/each}

	{#if asked || day}
		<p class="all back"><a class="tap" href={here}>← {m.boxes_all()}</a></p>
		{#if day}
			<DayView end={day} {here} boxes={boxItems} pieces={pieceItems} {stamp} ontick={tapTick} />
		{:else if box}
			{#key box.id}
				<BoxCard
					{box}
					{sync}
					{listingId}
					{rooms}
					letter={letterOf(box.room)}
					ticks={boxTicks}
					before={roomBefore(boxes, box.number)}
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
			{#if missingNumber !== null}
				<p class="intro">{m.boxes_make_hint({ number: missingNumber })}</p>
				<button type="button" class="make" onclick={() => add(missingNumber ?? undefined)}>
					{m.boxes_make_number({ number: missingNumber })}
				</button>
			{/if}
			<p class="intro">{m.boxes_missing()}</p>
		{/if}
	{:else}
		{#if boxes.length === 0}
			<p class="intro">{m.boxes_intro()}</p>
			<p class="intro">{m.boxes_new_hint()}</p>
			{@render scan()}
			<section class="labels" aria-labelledby="box-labels">
				<h2 id="box-labels" tabindex="-1">{m.boxes_labels_title()}</h2>
				{@render ahead()}
			</section>
		{:else}
			<form
				role="search"
				class="search"
				onsubmit={(event) => {
					event.preventDefault();
					// A box's own number, or the only one found, opens it. Otherwise the key
					// puts the keyboard away, and the list below it shows.
					const [first] = found;
					if (searching && first && (found.length === 1 || String(first.number) === query.trim()))
						// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here`
						void goto(boxUrl(first.id));
					else (document.activeElement as HTMLElement | null)?.blur();
				}}
			>
				<label for="box-search">{m.boxes_search()}</label>
				<div class="search-line">
					<input
						id="box-search"
						type="search"
						autocomplete="off"
						enterkeyhint="search"
						aria-describedby="box-search-hint"
						bind:value={query}
					/>
					{@render scan()}
				</div>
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
				{#if searching}
					<button type="button" class="link tap" onclick={clearSearch}>
						{m.boxes_search_clear()}
					</button>
				{:else}
					<!-- They are below the boxes, which can be many. -->
					<a class="tap" href="#box-labels">{m.boxes_labels_title()}</a>
				{/if}
			</div>
			{#if !searching}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here` -->
				<p class="day">
					<a class="button secondary" href="{here}?day=out">{m.boxes_day_link()}</a>
				</p>
			{/if}
			{#if searching && freeNumber(query) !== null && !boxes.some((one) => one.number === freeNumber(query))}
				{@const number = freeNumber(query) ?? 0}
				<p class="intro">{m.boxes_make_hint({ number })}</p>
				<button type="button" class="make secondary" onclick={() => add(number)}>
					{m.boxes_make_number({ number })}
				</button>
			{/if}
			{#if found.length > 0}
				<ul>
					{#each found as one (one.id)}
						{@render row(one)}
					{/each}
				</ul>
			{:else}
				<p class="intro">{m.boxes_found_none_hint()}</p>
				{#if unwritten.length > 0}
					<p class="intro" id="box-unwritten">{m.boxes_unwritten()}</p>
					<ul aria-labelledby="box-unwritten">
						{#each unwritten as one (one.id)}
							{@render row(one)}
						{/each}
					</ul>
				{/if}
			{/if}

			{#if !searching}
				<section class="labels" aria-labelledby="box-labels">
					<h2 id="box-labels" tabindex="-1">{m.boxes_labels_title()}</h2>
					<p class="small muted">{m.boxes_labels_intro()}</p>
					<p class="small muted">{m.boxes_labels_iphone()}</p>
					<RoomTapes
						rooms={letters}
						{boxes}
						ontape={(id: string, tape: Tape | null) => sync.setTape(id, tape)}
					/>
					<label class="single">
						<input type="checkbox" bind:checked={single} />
						{m.boxes_labels_single()}
					</label>
					{#if someNew}
						<p>{m.boxes_labels_new({ numbers: numberRanges(unopened, getLocale()) })}</p>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `labelsUrl` -->
						<a
							class="button"
							href="{labelsUrl}?numbers={unopened.join(',')}{copies}"
							target="_blank"
							rel="external"
							onclick={(event) => openLabels(event, { numbers: unopened.join(',') })}
						>
							{unopened.length === 1
								? m.boxes_labels_open_new_one()
								: m.boxes_labels_open_new({ count: unopened.length })}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
					<div class="range">
						<label>
							{m.boxes_labels_from()}
							<input
								type="text"
								inputmode="numeric"
								autocomplete="off"
								id="labels-from"
								maxlength="9"
								placeholder={String(numbers[0] ?? 1)}
								aria-invalid={labelsWrong === 'from' ? 'true' : undefined}
								aria-describedby={labelsWrong ? 'labels-wrong' : undefined}
								oninput={() => (labelsWrong = null)}
								bind:value={labelsFrom}
							/>
						</label>
						<label>
							{m.boxes_labels_to()}
							<input
								type="text"
								inputmode="numeric"
								autocomplete="off"
								id="labels-to"
								maxlength="9"
								placeholder={String(numbers.at(-1) ?? 1)}
								aria-invalid={labelsWrong === 'to' ? 'true' : undefined}
								aria-describedby={labelsWrong ? 'labels-wrong' : undefined}
								oninput={() => (labelsWrong = null)}
								bind:value={labelsTo}
							/>
						</label>
					</div>
					{#if labelsWrong}
						<p id="labels-wrong" class="error small" role="alert">{m.boxes_labels_wrong()}</p>
					{/if}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `labelsUrl` -->
					<a
						class="button secondary"
						href="{labelsUrl}?from={encodeURIComponent(labelsFrom)}&to={encodeURIComponent(
							labelsTo
						)}{copies}"
						target="_blank"
						rel="external"
						onclick={(event) => openLabels(event, { from: labelsFrom, to: labelsTo })}
					>
						{m.boxes_labels_open()}
					</a>
					{@render ahead()}
					<div class="papers">
						{#if roomsInUse(letters, boxes).length > 0}
							<p>
								<a
									class="tap"
									href={signsUrl}
									target="_blank"
									rel="external"
									onclick={(event) => openLabels(event, { paper: 'signs' })}
								>
									{m.boxes_signs_open()}
								</a>
								<span class="small muted">{m.boxes_signs_hint()}</span>
							</p>
						{/if}
						<p>
							<a
								class="tap"
								href={listUrl}
								target="_blank"
								rel="external"
								onclick={(event) => openLabels(event, { paper: 'list' })}
							>
								{m.boxes_list_open()}
							</a>
							<span class="small muted">{m.boxes_list_hint()}</span>
						</p>
					</div>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</section>
			{/if}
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
		removed={removedPhoto}
		onundo={undoRemove}
		onempty={() => document.getElementById('box-title')?.focus({ preventScroll: true })}
	/>

	<!-- Always in reach: the next box, and whether everything is saved. -->
	<p class="visually-hidden" role="status">{announced}</p>
	<SaveBar
		bind:height={barHeight}
		warning={!!(
			leaveBlocked ||
			lost.length ||
			renumbered.length ||
			labelProblem ||
			photoProblem ||
			tooMany ||
			hasProblem ||
			waiting
		)}
	>
		{#snippet message()}
			{#if leaveBlocked}
				{leaveBlocked === 'offline' ? m.viewing_offline_leave() : m.viewing_leave_refused()}
			{:else if lost.length > 0}
				{m.boxes_lost_bar({ number: lost[0][1].number })}
				<button type="button" class="link tap" onclick={showLost}>{m.boxes_lost_show()}</button>
			{:else if renumbered.length > 0}
				<!-- A wrong number on a box is found first when it is opened in the wrong room. -->
				{@const { id, from, to } = renumbered[0]}
				{m.boxes_renumbered({ from, to })}
				<button type="button" class="link tap" onclick={() => sync.numberChanged(id)}>
					{m.boxes_renumbered_done({ to })}
				</button>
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
			{:else if stuck}
				{stuck.theirs
					? m.boxes_stuck_theirs({ number: stuck.number })
					: m.boxes_stuck({ number: stuck.number })}
				{#if stuck.id !== box?.id}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `here` -->
					<a class="tap" href={boxUrl(stuck.id)}>{m.boxes_open()}</a>
				{/if}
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
		{#if day}
			{@render scan()}
		{:else}
			<button type="button" class="new" onclick={() => add()}>{m.boxes_new()}</button>
		{/if}
	</SaveBar>
</div>

<Scanner
	bind:this={scanner}
	title={day === 'out' ? m.boxes_day_out() : day === 'in' ? m.boxes_day_in() : m.boxes_scan_title()}
	aim={m.boxes_scan_aim()}
	goLabel={day ? m.boxes_scan_tick() : m.boxes_scan_go()}
	onread={readLabel}
	onnumber={typedNumber}
/>

{#if ticked.what !== null}
	<UndoSlip
		removal={ticked}
		text={(what: Ticked) => what.said}
		onundo={undoTickFromSlip}
		{barHeight}
	/>
{/if}

<UndoSlip
	{removal}
	text={(what: ShownBox | string) =>
		typeof what === 'string' ? m.viewing_photo_removed() : m.boxes_removed({ number: what.number })}
	onundo={undoFromSlip}
	{barHeight}
/>

<style>
	.boxes {
		display: flex;
		flex: 1;
		flex-direction: column;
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

	.lost {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.lost > :not(button) {
		flex: 1 0 100%;
		margin: 0;
	}

	.lost h2 {
		font-size: 1.1rem;
	}

	.lost .text {
		font-weight: 700;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.lost button,
	.found button,
	.new {
		min-height: 2.75rem;
	}

	.new {
		margin-left: auto;
	}

	.make {
		justify-self: start;
		align-self: flex-start;
		min-height: 2.75rem;
	}

	.day {
		margin: 0;
	}

	.search-line {
		display: flex;
		gap: 0.5rem;
	}

	.search-line input {
		flex: 1 1 0;
		min-width: 0;
	}

	.scan {
		display: inline-flex;
		flex: none;
		align-self: flex-start;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.75rem;
	}

	.scan svg {
		width: 1.4rem;
		height: 1.4rem;
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	:global(.done-bar) .scan {
		align-self: auto;
		margin-left: auto;
	}

	.ahead {
		width: 100%;
	}

	.ahead summary {
		min-height: 2.75rem;
		padding-block: 0.6rem;
		font-weight: 700;
	}

	.ahead-form,
	.papers {
		display: grid;
		justify-items: start;
		gap: 0.6rem;
	}

	.papers p,
	.ahead-form p {
		margin: 0;
	}

	.papers span {
		display: block;
	}

	.single {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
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

	/* Weight and a line, not a colour of its own: it stands in muted and dark text. */
	mark {
		background: none;
		color: inherit;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.15em;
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
