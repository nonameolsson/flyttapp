<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		drawingWidthCm,
		firstPlace,
		LINE_CM,
		lengthInCm,
		lineShare,
		MAX_ROOM_NAME,
		MAX_ROOMS,
		MIN_LINE,
		newRoom,
		roomAt,
		turned,
		unlikelyWidth,
		type Place,
		type Point,
		type Room
	} from '#lib/furniture.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { newDrawn } from '#lib/plan-clear.ts';
	import { layoutKey, parseKeptLayout } from '#lib/kept-layout.ts';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { confirmed, kept, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { correctPlan, measuredText, roomLabels, sizeText } from '#lib/plan-measure.ts';
	import { firstView, hasBack } from '#lib/plan-model.ts';
	import { furnishingOf } from '#lib/plan-print.ts';
	import type { ReadingState } from '#lib/plan-reading.ts';
	import { externalMapUrl } from '#lib/map/pins.ts';
	import FurnishTools from './FurnishTools.svelte';
	import { Furnishing } from './furnishing.svelte.ts';
	import PrintFurnishing from '../PrintFurnishing.svelte';
	import FurnitureForm from './FurnitureForm.svelte';
	import { HomeSun } from './home-sun.svelte.ts';
	import MaterialTools from './MaterialTools.svelte';
	import { placeSync } from './place-sync.svelte.ts';
	import PlanBoard from './PlanBoard.svelte';
	import RoomPhoto from './RoomPhoto.svelte';
	import { RoomLooks } from './room-looks.svelte.ts';
	import { RoomPhotos } from './room-photos.svelte.ts';
	import RoomPhotoTools from './RoomPhotoTools.svelte';
	import SunTools from './SunTools.svelte';
	import { WayIn } from './way-in.svelte.ts';
	import WayTools from './WayTools.svelte';
	import type { PageProps } from './$types';

	/** One floor plan with its scale and furniture; a new instance per plan. */
	let {
		data,
		form,
		plan,
		picture
	}: Pick<PageProps, 'data' | 'form'> & {
		/** Its address in the ad, which everything about it is saved under. */
		plan: string;
		/** Where the drawing is shown from. */
		picture: string;
	} = $props();

	/** What the keyboard's place moves to when the view it was in is replaced. */
	let goal:
		'scale' | 'measure' | 'rooms' | 'drawn' | 'pieces' | 'choose' | 'furnish' | 'used' | null =
		null;
	const lands = (name: typeof goal) => (node: HTMLElement) => {
		if (goal !== name) return;
		goal = null;
		node.focus({ preventScroll: true });
	};

	const metres = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 1 });

	let ratio = $state<number | null>(null);
	/** The drawing did not load: nothing on the page may ask for it. */
	let missing = $state(false);
	/** The member is correcting a scale that is already set. */
	let correcting = $state(false);

	const START: [Point, Point] = [
		{ x: 0.25, y: 0.5 },
		{ x: 0.75, y: 0.5 }
	];
	const savedLine = (): [Point, Point] =>
		data.scale
			? [
					{ x: data.scale.ax, y: data.scale.ay },
					{ x: data.scale.bx, y: data.scale.by }
				]
			: [{ ...START[0] }, { ...START[1] }];
	const lengthText = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 2, useGrouping: false });
	const savedLength = () => (data.scale ? lengthText(data.scale.length_cm) : '');
	let line = $state(untrack(savedLine));
	let length = $state(untrack(savedLength));
	let lengthField = $state<HTMLInputElement>();

	/** The answer to this page's own question to AI, over what was loaded. */
	let asked = $state<ReadingState | null>(null);
	const read = $derived(asked ?? data.reading);
	const reading = $derived(read.status === 'done' ? read.reading : null);
	/** The line on the drawing is the one AI found, as it found it. */
	const asRead = $derived.by(() => {
		if (!reading?.scale) return false;
		const { ax, ay, bx, by, length_cm } = reading.scale;
		// A saved line comes back with fewer decimals.
		const same = (a: number, b: number) => Math.abs(a - b) < 1e-3;
		return (
			same(line[0].x, ax) &&
			same(line[0].y, ay) &&
			same(line[1].x, bx) &&
			same(line[1].y, by) &&
			lengthInCm(length, 'm') === length_cm
		);
	});
	const suggested = $derived(asRead && !data.scale);
	/** The member wants to change AI's line, so its buttons and field are shown. */
	let fixing = $state(false);

	function useSuggestion() {
		if (!reading?.scale) return;
		const { ax, ay, bx, by, length_cm } = reading.scale;
		line = [
			{ x: ax, y: ay },
			{ x: bx, y: by }
		];
		length = lengthText(length_cm);
	}
	/** Never over a line or a length that the member has begun on. */
	function offer() {
		const untouched =
			length.trim() === '' && line.every((end, i) => end.x === START[i].x && end.y === START[i].y);
		if (!data.scale && untouched) useSuggestion();
	}
	untrack(offer);

	const BUSY_MS = 5_000;
	let left = false;
	/** Has AI read the plan; `tries` is how often to look again while someone else's page does. */
	async function ask(tries = 20) {
		asked = { status: 'busy' };
		const answer = await fetch(
			resolve('/(app)/listings/[id]/furniture/reading', { id: data.listing.id }),
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ plan })
			}
		)
			.then((response) =>
				response.ok && !response.redirected ? (response.json() as Promise<ReadingState>) : null
			)
			.catch(() => null);
		if (left) return;
		if (answer?.status === 'busy' && tries > 0) {
			setTimeout(() => {
				if (!left) void ask(tries - 1);
			}, BUSY_MS);
			return;
		}
		asked = answer && answer.status !== 'busy' ? answer : { status: 'failed', again: true };
		offer();
	}
	/** The button goes away while AI reads, so the keyboard's place goes to the heading. */
	function askAgain() {
		void ask();
		void tick().then(() => title?.focus({ preventScroll: true }));
	}
	/** AI looks for what it did not know to look for when it read the plan; the rest stands. */
	let asking = $state(false);
	/** The furniture is what the page waits for; wardrobes only show in 3D when they come. */
	const looking = $derived(asking && !reading?.furniture);
	async function look() {
		asking = true;
		const answer = await fetch(
			resolve('/(app)/listings/[id]/furniture/reading', { id: data.listing.id }),
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ plan })
			}
		)
			.then((response) =>
				response.ok && !response.redirected ? (response.json() as Promise<ReadingState>) : null
			)
			.catch(() => null);
		if (left) return;
		asking = false;
		if (answer?.status === 'done') asked = answer;
	}
	onMount(() => {
		const isPartial =
			reading && (!reading.wardrobes || !reading.windows || (!reading.furniture && !data.cleared));
		if (data.ai && isPartial) void look();
		if (data.ai && (data.reading.status === 'none' || data.reading.status === 'busy')) void ask();
		return () => {
			left = true;
		};
	});

	/** The rooms as they are drawn, before what was measured in the home corrects them (7.15). */
	const drawnRooms = $derived(data.rooms ?? reading?.rooms ?? []);
	const corrected = $derived(
		ratio
			? correctPlan(drawnRooms, data.measures, data.scale ?? reading?.scale ?? null, ratio)
			: null
	);
	/** The scale comes from what was measured, and until the drawing has loaded it is taken to. */
	const byMeasure = $derived(corrected ? corrected.byMeasure : data.measures.length > 0);
	const measuring = $derived((data.scale === null && !byMeasure) || correcting);
	/** Nothing but a yes is needed. */
	const settled = $derived(measuring && suggested && !fixing);
	const rooms = $derived(corrected?.rooms ?? drawnRooms);
	const measured = $derived(corrected?.measured ?? []);
	/** The rooms whose measurements wait for a yes. */
	const inDoubt = $derived(
		new Intl.ListFormat(getLocale()).format(
			roomLabels(drawnRooms).filter((_, i) => corrected?.doubts[i])
		)
	);
	const measureUrl = $derived(
		`${resolve('/(app)/listings/[id]/viewing', { id: data.listing.id })}${inDoubt ? '?answer' : ''}#viewing-measure`
	);
	const wardrobes = $derived(reading?.wardrobes ?? []);
	const windows = $derived(reading?.windows ?? null);
	/** What the floors, walls and kitchen are made of in 3D. */
	const looks = new RoomLooks({
		listing: untrack(() => data.listing.id),
		plan: untrack(() => plan),
		rooms: () => rooms,
		loaded: () => data.materialsRead,
		saved: () => data.materials,
		ai: () => data.ai,
		photos: () => data.photos.ad.length
	});
	onDestroy(() => looks.close());
	let showRooms = $state(true);
	/** The drawing's own furniture, which is hidden unless a member wants to see it. */
	const drawn = $derived(data.cleared ?? reading?.furniture ?? []);
	let hideDrawn = $state(true);
	/** The rooms, or the drawing's own furniture, while they are corrected; null otherwise. */
	let draft = $state<Room[] | null>(null);
	/** It is the furniture that is corrected. */
	let marking = $state(false);
	let room = $state<number | null>(null);

	/** Corrections that would be lost by leaving. */
	const roomsUnsaved = $derived(
		draft !== null && JSON.stringify(draft) !== JSON.stringify(marking ? drawn : drawnRooms)
	);
	beforeNavigate((navigation) => {
		if (!roomsUnsaved && !looks.unsaved) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (
			navigation.type === 'leave' ||
			!confirm(
				!roomsUnsaved ? m.fit_look_leave() : marking ? m.fit_drawn_leave() : m.fit_rooms_leave()
			)
		)
			navigation.cancel();
	});

	function correct(what: 'rooms' | 'drawn') {
		marking = what === 'drawn';
		draft = (marking ? drawn : drawnRooms).map((area) => ({ ...area }));
		room = null;
		selected = null;
	}
	function addRoom() {
		if (!draft || draft.length >= MAX_ROOMS) return;
		draft.push(
			marking ? newDrawn(m.fit_drawn_new(), draft, rooms) : newRoom(m.fit_room_new(), draft)
		);
		room = draft.length - 1;
	}
	function stopCorrecting() {
		if (roomsUnsaved && !confirm(m.fit_rooms_discard())) return;
		goal = marking ? 'drawn' : 'rooms';
		draft = null;
	}
	function removeRoom() {
		if (!draft || room === null) return;
		draft.splice(room, 1);
		goal = 'choose';
		room = null;
	}
	/** Saving was tried with a room that has no name. */
	let nameMissing = $state(false);
	let roomName = $state<HTMLInputElement>();
	const roomNameWrong = $derived(
		nameMissing && draft !== null && room !== null && draft[room]?.name.trim() === ''
	);
	const saveRooms: SubmitFunction = (input) => {
		const nameless = draft?.findIndex(({ name }) => name.trim() === '') ?? -1;
		nameMissing = nameless >= 0;
		if (nameMissing) {
			input.cancel();
			room = nameless;
			void tick().then(() => roomName?.focus());
			return;
		}
		goal = marking ? 'drawn' : 'rooms';
		if (marking) hideDrawn = true;
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type === 'success') draft = null;
				else goal = null;
			}
		})(input);
	};
	const roomSize = (area: Room, i?: number) =>
		drawingCm && ratio
			? sizeText(area, drawingCm, ratio, i === undefined ? undefined : measured[i])
			: '';

	/** The whole drawing's width by the line as it stands, to check it against. */
	const measuredCm = $derived.by(() => {
		const cm = lengthInCm(length, 'm');
		if (cm === null || cm < LINE_CM.min || cm > LINE_CM.max || !ratio) return null;
		const [a, b] = line;
		return drawingWidthCm({ ax: a.x, ay: a.y, bx: b.x, by: b.y, length_cm: cm }, ratio);
	});
	const unlikely = $derived(
		measuredCm && ratio
			? unlikelyWidth(measuredCm, ratio, data.listing.type === 'room' ? null : data.listing.size_m2)
			: null
	);
	const lineTooShort = $derived(ratio !== null && lineShare(line[0], line[1], ratio) < MIN_LINE);
	// A scale that only AI has read counts once a member has said so, or has measured.
	const drawingCm = $derived(data.scale || byMeasure ? (corrected?.drawingCm ?? null) : null);

	const saveScale: SubmitFunction = (input) => {
		if (lineTooShort) return input.cancel();
		const first = data.scale === null;
		if (!first) goal = 'scale';
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type === 'success') correcting = fixing = false;
				else goal = null;
				// The view had already changed, and SvelteKit then let go of the focus.
				if (type === 'success' && first) {
					void tick().then(() => {
						title?.focus({ preventScroll: true });
						// What was added while the scale was not known yet.
						placeNew(waiting, false);
						waiting = [];
					});
				}
			}
		})(input);
	};
	function changeScale() {
		line = savedLine();
		length = savedLength();
		offer();
		goal = 'measure';
		correcting = true;
	}
	const scaleProblem = $derived(form && 'scaleProblem' in form ? form.scaleProblem : null);

	const sync = untrack(() =>
		placeSync(resolve('/(app)/listings/[id]/furniture', { id: data.listing.id }), plan)
	);
	/** Moves made on this page, over what the server last said. */
	let moved = $state<Record<string, Place | null>>(
		sync.open(() => {
			saveFailure.show(m.fit_gone());
			void fresh(() => {});
		})
	);
	onDestroy(() => sync.close());
	let selected = $state<string | null>(null);
	/** What is shown (spec 7.21): 3D and photos once the rooms and the scale are known. */
	let shows = $state<'drawing' | '3d' | 'photo'>('drawing');
	const has3d = $derived(
		!measuring && !draft && !missing && drawingCm !== null && rooms.length > 0
	);
	const in3d = $derived(has3d && shows === '3d');
	const inPhoto = $derived(has3d && shows === 'photo');
	const roomPhotos = new RoomPhotos({
		listing: untrack(() => data.listing.id),
		plan: untrack(() => plan),
		picture: untrack(() => picture),
		photos: () => data.photos,
		rooms: () => rooms,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		pieces: () => pieces
	});
	/** Whether the chosen piece can be carried in, and the doors as the household measured them. */
	const wayIn = new WayIn({
		doors: () => reading?.doors ?? [],
		saved: () => data.doors,
		home: () => homeSun.home,
		rooms: () => rooms,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		chosen: () => chosen,
		pieces: () => pieces
	});
	const homeSun: HomeSun = new HomeSun({
		rooms: () => rooms,
		doors: () => wayIn.doors,
		wardrobes: () => wardrobes,
		windows: () => windows,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		position: () => {
			const { lat, lng } = data.listing;
			return lat !== null && lng !== null ? { lat, lng } : null;
		},
		saved: () => data.scale?.north ?? null,
		read: () => reading?.north ?? null,
		facing: () => data.facing
	});
	const furnishing = new Furnishing({
		home: () => homeSun.home,
		rooms: () => rooms,
		kitchen: () => looks.kitchen,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		furniture: () => data.furniture,
		placed: () => placedBy(standsAt)
	});
	onDestroy(() => furnishing.close());
	function startFurnishing() {
		const place = chosen?.place;
		const area = place && roomAt(place, rooms);
		furnishing.start(area ? rooms.indexOf(area) : in3d ? view.where : null);
		if (!furnishing.open) return;
		if (!in3d) shows = 'drawing';
		selected = null;
		taken = undone = null;
		void tick().then(() => title?.focus({ preventScroll: true }));
		toCard();
	}
	/** The suggestion is looked at in the picture: up to it, but only when it is mostly out of sight. */
	function lookAt() {
		selected = null;
		const picture = card?.querySelector('.view, .solid')?.getBoundingClientRect();
		if (!picture) return;
		const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
		const seen = Math.min(picture.bottom, innerHeight - 4 * rem) - Math.max(picture.top, 3 * rem);
		if (seen < 0.6 * picture.height) toCard();
	}
	function useSuggested() {
		goal = 'used';
		for (const [id, place] of Object.entries(furnishing.use())) put(id, place);
		selected = null;
		undone = null;
		toCard();
	}
	function closeSuggested() {
		goal = 'furnish';
		selected = null;
		taken = null;
		furnishing.leave('close');
	}
	/** Everything that moves a piece, while a suggestion is looked at. */
	let more = $state(false);

	/** The work on a suggestion is kept in the browser, so that a page loaded again has it. */
	const layoutAt = untrack(() => layoutKey(data.listing.id, plan));
	/** Measuring at the viewing can change the scale alone, and what fits with it. */
	const sizesKey = $derived(JSON.stringify([drawingCm, rooms]));
	let resumed = $state(false);
	$effect(() => {
		if (resumed || !homeSun.home || !drawingCm || !ratio) return;
		resumed = true;
		untrack(() => {
			try {
				const kept = parseKeptLayout(sessionStorage.getItem(layoutAt), sizesKey);
				if (kept && !furnishing.open) void furnishing.resume(kept);
			} catch {
				// Storage is turned off.
			}
		});
	});
	$effect(() => {
		if (!resumed) return;
		const kept = furnishing.kept(sizesKey);
		try {
			if (kept) sessionStorage.setItem(layoutAt, JSON.stringify(kept));
			else sessionStorage.removeItem(layoutAt);
		} catch {
			// As above.
		}
	});

	/** In 3D the room that is furnished is seen with up as on the drawing; afterwards, what was seen. */
	let viewBefore: ReturnType<typeof firstView> | null = null;
	$effect(() => {
		const { open, room } = furnishing;
		untrack(() => {
			const home = homeSun.home;
			const floor = home?.floors[room];
			if (open && home && floor) {
				viewBefore ??= $state.snapshot(view);
				const size = (area: { x1: number; x2: number; z1: number; z2: number }) =>
					Math.max((area.x2 - area.x1) / 1.25, area.z2 - area.z1);
				view = {
					...firstView(),
					heading: 0,
					above: 0,
					zoom: Math.min(1, Math.max(0.25, (1.3 * size(floor)) / size(home.bounds))),
					at: { x: (floor.x1 + floor.x2) / 2, z: (floor.z1 + floor.z2) / 2 }
				};
			} else if (!open && viewBefore) {
				view = viewBefore;
				viewBefore = null;
			}
		});
	});
	let furnishTools = $state<{ focus: () => void }>();
	/** What a suggestion moved is back where it stood, but for these, moved since by hand. */
	let undone = $state<string[] | null>(null);
	function undoSuggested() {
		const { places, kept } = furnishing.undo();
		for (const [id, place] of Object.entries(places)) put(id, place);
		selected = null;
		undone = kept;
		title?.focus({ preventScroll: true });
	}
	/** A photo is being marked, so the rest of the page is folded; nothing typed there is lost. */
	const folding = $derived(
		inPhoto &&
			roomPhotos.photo !== null &&
			!roomPhotos.unsupported &&
			!roomPhotos.missing &&
			roomPhotos.step !== 'shown'
	);
	let unfolded = $state(false);

	/** What was looked at, for a page that is loaded again (`+page.svelte`). */
	export const looksAt = () => ({ plan, shows, photo: roomPhotos.key });
	export function lookAgain(at: ReturnType<typeof looksAt>) {
		if (at.plan !== plan) return;
		shows = at.shows;
		if (at.shows === 'photo' && at.photo) roomPhotos.choose(at.photo);
	}

	/** Kept while the drawing is shown, so that a piece can be moved there and looked at again. */
	let view = $state(firstView());
	let solidHome = $state<{ visit: (to: number | null) => void }>();
	let unsupported = $state(false);
	/** Floors and walls are being corrected, so all but that and the picture is put aside. */
	const painting = $derived(in3d && !unsupported && looks.draft !== null);
	/** Above the drawing it is said that a suggestion was used or undone, and if that is not saved. */
	const tells = $derived(!furnishing.open && !inPhoto && !painting);
	const told = $derived(tells && Boolean(furnishing.before ?? undone));
	/** Rooms are known by their order, so other rooms are seen from above first. */
	const roomsKey = $derived(JSON.stringify(rooms));
	let seenRooms = untrack(() => roomsKey);
	$effect.pre(() => {
		if (roomsKey === seenRooms) return;
		seenRooms = roomsKey;
		view = firstView();
		viewBefore = null;
		furnishing.close();
		furnishing.closed = null;
	});
	let drawingButton = $state<HTMLButtonElement>();
	function toDrawing() {
		shows = 'drawing';
		void tick().then(() => drawingButton?.focus({ preventScroll: true }));
	}
	const turnById = (id: string, by: number) => {
		const place = placeOf(id);
		if (place) turn(id, place, by);
	};
	let card = $state<HTMLElement>();
	let title = $state<HTMLElement>();
	let board = $state<{ tell: () => void; focusPiece: (id: string) => void }>();
	function turn(id: string, place: Place, by: number) {
		put(id, { ...place, turn: turned(place.turn, by) });
		board?.tell();
	}

	/** Where a piece is on the drawing: in the suggestion that is looked at, or for real. */
	const placeOf = (id: string): Place | null =>
		furnishing.places && id in furnishing.places ? furnishing.places[id] : standsAt(id);
	const standsAt = (id: string): Place | null => {
		if (id in moved) return moved[id];
		const saved = data.places.find((place) => place.furniture_id === id);
		return saved ? { x: saved.x, y: saved.y, turn: saved.turn } : null;
	};
	const placedBy = (where: (id: string) => Place | null) =>
		data.furniture.flatMap((piece) => {
			const place = where(piece.id);
			return place ? [{ piece, place }] : [];
		});
	const pieces = $derived(placedBy(placeOf));
	/** What can be printed, as it stands, not as in a suggestion: this drawing and the home's others. */
	const printing = $derived(
		furnishingOf(
			[
				{
					measured: data.scale !== null || byMeasure,
					hasRooms: rooms.length > 0,
					placed: placedBy(standsAt).map(({ piece }) => piece.id)
				},
				...data.others
			],
			data.furniture.filter(({ coming }) => coming !== false).map(({ id }) => id)
		)
	);
	const chosen = $derived(pieces.find(({ piece }) => piece.id === selected) ?? null);

	function put(id: string, place: Place | null, done = true) {
		// A suggestion can be changed before it is used, and is not saved until then.
		if (furnishing.put(id, place)) return;
		moved[id] = place;
		wayIn.moving = !done;
		if (done) sync.put(id, place);
	}

	/** Added before the scale was known. */
	let waiting: string[] = [];
	/** Onto free floor, or back where it stood before it was taken away. */
	function placeNew(ids: string[], show = true) {
		if (!drawingCm || !ratio) return;
		for (const id of ids) {
			const piece = data.furniture.find((one) => one.id === id);
			if (!piece) continue;
			put(id, stood[id] ?? firstPlace(piece, pieces, rooms, drawingCm, ratio));
			selected = id;
		}
		if (taken && ids.includes(taken.id)) taken = null;
		const last = ids.at(-1);
		if (!show || !last) return;
		void tick().then(() => board?.focusPiece(last));
		// The button is below the drawing, which may be out of sight.
		toCard();
	}

	function toCard() {
		card?.scrollIntoView({
			block: 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	}
	/** From the furniture up to the scale, which it needs before it can be drawn. */
	function toScale() {
		title?.focus({ preventScroll: true });
		toCard();
	}

	/** Where each piece stood when it was taken off the drawing on this page. */
	const stood: Record<string, Place> = {};
	/** The piece that the slip offers to put back. */
	let taken = $state.raw<{ id: string; name: string; place: Place; from: unknown[] } | null>(null);
	/** What it was taken away in: a suggestion, or the household's own drawing. */
	const within = $derived([furnishing.found, furnishing.shown]);
	const slip = $derived(taken?.from.every((one, i) => one === within[i]) ? taken : null);
	function putBack() {
		if (!slip) return;
		const { id, place } = slip;
		// A place in a suggestion is never remembered for the drawing itself.
		if (!furnishing.put(id, place)) return placeNew([id]);
		taken = null;
		selected = id;
		void tick().then(() => (in3d ? furnishTools?.focus() : board?.focusPiece(id)));
		toCard();
	}
	function reopenSuggested() {
		selected = null;
		if (inPhoto) shows = 'drawing';
		furnishing.reopen();
		void tick().then(() => furnishTools?.focus());
	}
	/** What the slip at the foot of the screen offers to undo. */
	const notice = $derived.by(() => {
		if (slip) {
			const text = m.fit_taken({ name: slip.name });
			return { text, undo: putBack, close: () => (taken = null) };
		}
		if (!furnishing.closed) return null;
		const close = () => (furnishing.closed = null);
		return { text: m.furnish_closed(), undo: reopenSuggested, close };
	});
	let noticeHeld = $state(false);
	const NOTICE_MS = 10_000;
	$effect(() => {
		if (!notice || noticeHeld) return;
		const timer = setTimeout(notice.close, NOTICE_MS);
		return () => clearTimeout(timer);
	});
	function takeAway({ id, name }: { id: string; name: string }, place: Place) {
		if (furnishing.shown === null) stood[id] = place;
		put(id, null);
		taken = { id, name, place, from: within };
		if (furnishing.open) void tick().then(() => furnishTools?.focus());
		noticeHeld = false;
	}

	/** The drawing has what is needed to ask, from the list of furniture too. A suggestion is not asked about. */
	const canAsk = $derived(has3d && !measuring && !draft && !missing && !furnishing.open);
	const asksWay = $derived(canAsk && !in3d && !inPhoto && chosen !== null);
	const showsWay = $derived(wayIn.on && asksWay);
	/** The answer, for screen readers. */
	let waySaid = $state('');
	let wayButton = $state<HTMLButtonElement>();
	function closeWay() {
		wayIn.ask(false);
		wayButton?.focus();
	}
	/** From the list, which is far from the drawing that shows the way. */
	function askAbout(id: string) {
		shows = 'drawing';
		selected = id;
		wayIn.ask(true, true);
	}
	const LEVEL = { ok: m.way_stamp_ok, tight: m.way_stamp_tight, no: m.way_stamp_no };
	/** One piece at a time, when nothing else is going on: a large home takes a while. */
	$effect(() => {
		const { next } = wayIn;
		if (!next || !canAsk) return;
		const check = () => wayIn.check(next);
		if (!('requestIdleCallback' in window)) {
			const timer = setTimeout(check, 50);
			return () => clearTimeout(timer);
		}
		const idle = requestIdleCallback(check, { timeout: 1000 });
		return () => cancelIdleCallback(idle);
	});

	let editing = $state<string | null>(null);
	const formId = $derived(form && 'id' in form ? form.id : null);
	/** What could not be done with a piece: said beside its button, which may be far down the list. */
	const failedAt = $derived(form && 'actionError' in form ? form.actionError : null);
	const comingSaved = $derived.by(() => {
		if (!form || !('comingSaved' in form)) return '';
		const name = data.furniture.find((piece) => piece.id === form.id)?.name;
		if (!name) return '';
		return form.comingSaved
			? m.furniture_coming_saved({ name })
			: m.furniture_not_coming_saved({ name });
	});
	const problemsOf = (id: string) => ({
		values: formId === id && form && 'values' in form ? form.values : null,
		errors: (formId === id && form && 'errors' in form && form.errors) || {}
	});

	const pieceSize = ({ width_cm, depth_cm, height_cm }: (typeof data.furniture)[number]) =>
		`${[width_cm, depth_cm, ...(height_cm ? [height_cm] : [])].join(' × ')} cm`;

	/** A new piece goes straight onto the plan: that is why it was added. */
	const add: SubmitFunction = (input) => {
		const answered = kept({ navigate: false })(input);
		return async (outcome) => {
			const { result } = outcome;
			if (typeof answered === 'function') await answered(outcome);
			if (result.type !== 'success') return;
			const { added } = (result.data ?? {}) as { added?: { ids: string[] } };
			if (!added) return;
			if (measuring || !drawingCm) {
				waiting.push(...added.ids);
				void tick().then(() => addTitle?.focus({ preventScroll: true }));
			} else placeNew(added.ids);
		};
	};
	/** Furniture is not drawn until the scale is saved, which must be said where it is added. */
	const hidden = $derived(measuring && !missing);
	const justAdded = $derived(Boolean(form && 'added' in form && form.added));
	let addTitle = $state<HTMLElement>();
	let furnitureTitle = $state<HTMLElement>();
	function closeEdit(id: string) {
		editing = null;
		void tick().then(() => document.getElementById(`change-${id}`)?.focus({ preventScroll: true }));
	}
	/** The other member has removed the piece: the list follows, and a message says so. */
	async function dropGone() {
		editing = null;
		await fresh(() => {});
		await tick();
		furnitureTitle?.focus({ preventScroll: true });
	}
	const save = kept({
		reset: false,
		navigate: false,
		after: (type) => {
			if (type === 'success' && editing) closeEdit(editing);
		}
	});
</script>

{#snippet head()}
	{#if measuring}
		<h2 id="work-title" tabindex="-1" bind:this={title} {@attach lands('measure')}>
			{m.fit_scale_title()}
		</h2>
		<div role="status">
			{#if reading?.kind === 'tilted'}
				<p class="ai">{m.fit_ai_tilted()}</p>
			{:else if missing}
				<!-- The drawing says so itself. -->
			{:else if suggested}
				<p><strong>{m.fit_ai_scale()}</strong> {m.fit_ai_scale_check()}</p>
			{:else if read.status === 'busy'}
				<p class="ai">{m.fit_ai_busy()}</p>
			{:else if reading && !reading.scale}
				<p class="ai">{m.fit_ai_no_scale()}</p>
			{:else if read.status === 'failed' && data.ai}
				<p class="ai">{read.again ? m.fit_ai_failed() : m.fit_ai_failed_last()}</p>
			{/if}
		</div>
		{#if !missing}
			{#if reading?.scale && !asRead}
				<button type="button" class="link tap" onclick={useSuggestion}>{m.fit_ai_use()}</button>
			{:else if data.ai && read.status === 'failed' && read.again}
				<button type="button" class="link tap" onclick={askAgain}>{m.fit_ai_again()}</button>
			{/if}
			{#if !settled}
				<p>{suggested ? m.fit_scale_adjust() : m.fit_scale_how()}</p>
			{/if}
		{/if}
	{:else if draft}
		<h2
			id="work-title"
			tabindex="-1"
			bind:this={title}
			{@attach (node: HTMLElement) => node.focus({ preventScroll: true })}
		>
			{marking ? m.fit_drawn_title() : m.fit_rooms_correct()}
		</h2>
		{#if !missing}<p>{marking ? m.fit_drawn_how() : m.fit_rooms_how()}</p>{/if}
	{:else}
		<h2 id="work-title" tabindex="-1" bind:this={title}>
			{furnishing.open ? m.furnish_title() : m.fit_plan_title()}
		</h2>
		<!-- Also once the scale is saved, as the sizes are then still wrong. -->
		{#if reading?.kind === 'tilted'}<p class="ai">{m.fit_ai_tilted()}</p>{/if}
		{#if has3d}
			<div class="buttons" role="group" aria-label={m.fit_3d_show()}>
				<button
					type="button"
					class="secondary shows"
					aria-pressed={!in3d && !inPhoto}
					bind:this={drawingButton}
					onclick={() => (shows = 'drawing')}
				>
					{m.fit_3d_drawing()}
				</button>
				<button
					type="button"
					class="secondary shows"
					aria-pressed={in3d}
					onclick={() => (shows = '3d')}
				>
					{m.fit_3d()}
				</button>
				{#if !furnishing.open}
					<button
						type="button"
						class="secondary shows"
						aria-pressed={inPhoto}
						onclick={() => {
							shows = 'photo';
							selected = null;
						}}
					>
						{m.fit_photo()}
					</button>
				{/if}
			</div>
		{/if}
		{#if tells}
			<div role="status">
				{#if furnishing.before}
					<p class={sync.failing ? 'error' : 'success'} id="furnish-used">
						{sync.failing ? m.fit_unsaved() : m.furnish_used()}
					</p>
				{:else if undone}
					<p>
						{#if sync.failing}
							{m.fit_unsaved()}
						{:else if undone.length > 0}
							{m.furnish_undone_but({
								names: new Intl.ListFormat(getLocale()).format(undone)
							})}
						{:else}
							{m.furnish_undone()}
						{/if}
					</p>
				{/if}
			</div>
			{#if furnishing.before}
				<div class="buttons">
					<!-- The keyboard lands here, so this is where a screen reader says what happened. -->
					<button
						type="button"
						class="secondary"
						aria-describedby="furnish-used"
						{@attach lands('used')}
						onclick={undoSuggested}
					>
						{m.feed_undo()}
					</button>
				</div>
			{/if}
		{/if}
	{/if}
{/snippet}

{#snippet solid()}
	{#if drawingCm && ratio}
		<!-- three.js is only fetched here, once 3D is asked for. -->
		{#await import('./PlanModel.svelte')}
			<p class="picture building" role="status">{m.fit_3d_loading()}</p>
		{:then { default: PlanModel }}
			<PlanModel
				bind:this={solidHome}
				{rooms}
				home={homeSun.home}
				sunlight={painting ? null : homeSun.light}
				{drawingCm}
				{ratio}
				{pieces}
				looks={looks.looks}
				kitchen={looks.kitchen}
				ceiling={data.ceiling}
				{measured}
				busy={looks.read.status === 'busy'}
				current={looks.draft ? looks.room : null}
				near={furnishing.open ? furnishing.room : null}
				bind:selected
				bind:view
				bind:unsupported
				onturn={turnById}
				ondrawing={toDrawing}
			/>
		{:catch}
			<p role="status">{m.fit_3d_failed()}</p>
		{/await}
	{/if}
{/snippet}

{#snippet photo()}
	<RoomPhoto photos={roomPhotos} bind:chosen={selected} />
{/snippet}

{#snippet question()}
	{#if asksWay && chosen}
		<button
			type="button"
			class="secondary shows"
			aria-label={m.way_title({ name: chosen.piece.name })}
			aria-pressed={wayIn.asked}
			bind:this={wayButton}
			onclick={() => wayIn.ask(!wayIn.asked)}
		>
			{m.way_show()}
		</button>
	{/if}
{/snippet}

{#snippet answer()}
	{#if showsWay && chosen}
		<WayTools {wayIn} {rooms} {plan} bind:said={waySaid} onclose={closeWay} />
	{/if}
	<!-- Always here, so that a screen reader hears the first answer too. -->
	<p class="visually-hidden" role="status">{showsWay ? waySaid : ''}</p>
{/snippet}

{#snippet turns()}
	<!-- Turning a piece changes nothing about the way in, so the answer has the room. -->
	{#if !measuring && !draft && !missing && !painting && !showsWay}
		{#if chosen}
			{@const { piece, place } = chosen}
			<div class="buttons" role="group" aria-label={piece.name}>
				{#if in3d || inPhoto || furnishing.open}<strong class="named">{piece.name}</strong>{/if}
				<button type="button" class="secondary" onclick={() => turn(piece.id, place, 90)}>
					{m.fit_turn()}
				</button>
				{#if !furnishing.open || more}
					<button type="button" class="secondary" onclick={() => turn(piece.id, place, 15)}>
						{m.fit_turn_little()}
					</button>
				{/if}
				<button
					type="button"
					class="secondary"
					onclick={() => {
						if (!furnishing.open) goal = 'pieces';
						takeAway(piece, place);
					}}
				>
					{m.fit_take_away()}
				</button>
				{#if furnishing.open}
					<button
						type="button"
						class="secondary"
						aria-expanded={more}
						onclick={() => (more = !more)}
					>
						{more ? m.fit_less() : m.fit_more()}
					</button>
				{/if}
			</div>
		{:else if !inPhoto && !furnishing.open && (!in3d || (!unsupported && !homeSun.on))}
			<p class="muted" tabindex="-1" {@attach lands('pieces')}>
				{pieces.length === 0
					? m.fit_none_placed()
					: !in3d
						? m.fit_drag()
						: view.where === null
							? m.fit_3d_pieces()
							: m.fit_3d_pieces_inside()}
			</p>
		{/if}
	{/if}
{/snippet}

{#snippet tools()}
	{#if missing}
		{#if draft}
			<button type="button" class="secondary" onclick={stopCorrecting}>{m.fit_cancel()}</button>
		{/if}
	{:else if measuring}
		<form method="POST" action="?/scale" use:enhance={saveScale}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name="ratio" value={ratio} />
			<input type="hidden" name="ax" value={line[0].x} />
			<input type="hidden" name="ay" value={line[0].y} />
			<input type="hidden" name="bx" value={line[1].x} />
			<input type="hidden" name="by" value={line[1].y} />
			{#if settled}
				<input type="hidden" name="length" value={length} />
			{:else}
				<label>
					{m.fit_scale_length()}
					<input
						name="length"
						bind:value={length}
						inputmode="decimal"
						autocomplete="off"
						required
						bind:this={lengthField}
						aria-invalid={scaleProblem === 'length' ? true : undefined}
						aria-describedby={reading?.scale ? undefined : 'fit-scale-hint'}
					/>
				</label>
				{#if !reading?.scale}
					<p class="muted small" id="fit-scale-hint">{m.fit_scale_hint()}</p>
				{/if}
			{/if}
			<div role="status">
				{#if lineTooShort}
					<p class="check">{m.fit_line_short()}</p>
				{:else if measuredCm}
					<p class="check">
						{settled
							? m.fit_scale_found({ length, width: metres(measuredCm) })
							: m.fit_scale_check({ width: metres(measuredCm) })}
					</p>
					{#if unlikely}
						<p class="error">
							{unlikely === 'large' ? m.fit_scale_large() : m.fit_scale_small()}
						</p>
					{/if}
				{/if}
			</div>
			{#if scaleProblem}
				<p class="error" role="alert">
					{scaleProblem === 'length'
						? m.fit_scale_length_error()
						: scaleProblem === 'line'
							? m.fit_line_short()
							: m.error_generic()}
				</p>
			{/if}
			<div class="buttons">
				<button type="submit" disabled={!ratio}>{m.fit_scale_save()}</button>
				{#if settled}
					<button
						type="button"
						class="secondary"
						onclick={() => {
							fixing = true;
							void tick().then(() => lengthField?.focus());
						}}
					>
						{m.fit_scale_fix()}
					</button>
				{/if}
				{#if correcting}
					<button
						type="button"
						class="secondary"
						onclick={() => {
							goal = 'scale';
							correcting = false;
							line = savedLine();
							length = savedLength();
						}}
					>
						{m.fit_cancel()}
					</button>
				{/if}
			</div>
			{#if !data.scale}<p class="muted small">{m.fit_later_scale()}</p>{/if}
		</form>
	{:else if draft}
		<form method="POST" action={marking ? '?/cleared' : '?/rooms'} use:enhance={saveRooms}>
			<input type="hidden" name="plan" value={plan} />
			<input type="hidden" name={marking ? 'pieces' : 'rooms'} value={JSON.stringify(draft)} />
			{#if room !== null && draft[room] && marking}
				<button type="button" class="link tap" onclick={removeRoom}>
					{m.fit_drawn_remove({ name: draft[room].name })}
				</button>
			{:else if room !== null && draft[room]}
				<label>
					{m.fit_room_name()}
					<input
						bind:value={draft[room].name}
						bind:this={roomName}
						maxlength={MAX_ROOM_NAME}
						autocomplete="off"
						aria-invalid={roomNameWrong ? true : undefined}
						aria-describedby={roomNameWrong ? 'fit-room-name-error' : undefined}
					/>
				</label>
				{#if roomNameWrong}
					<p class="error" role="alert" id="fit-room-name-error">{m.fit_room_name_error()}</p>
				{/if}
				<p class="check">{roomSize(draft[room])}</p>
				<button type="button" class="link tap" onclick={removeRoom}>
					{m.fit_room_remove({ name: draft[room].name })}
				</button>
			{:else}
				<p class="muted" tabindex="-1" {@attach lands('choose')}>
					{marking
						? draft.length > 0
							? m.fit_drawn_choose()
							: m.fit_drawn_none()
						: m.fit_room_choose()}
				</p>
			{/if}
			{#if form && (('roomsProblem' in form && form.roomsProblem) || ('clearedProblem' in form && form.clearedProblem))}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<div class="buttons">
				<button type="submit">{marking ? m.fit_drawn_save() : m.fit_rooms_save()}</button>
				<button type="button" class="secondary" onclick={addRoom}>
					{marking ? m.fit_drawn_add() : m.fit_room_add()}
				</button>
				<button type="button" class="secondary" onclick={stopCorrecting}>
					{m.fit_cancel()}
				</button>
			</div>
		</form>
	{:else if furnishing.open}
		<FurnishTools
			bind:this={furnishTools}
			{furnishing}
			isMeasured={Boolean(measured[furnishing.room]?.width && measured[furnishing.room]?.length)}
			onuse={useSuggested}
			onshow={lookAt}
			onclose={closeSuggested}
		/>
	{:else}
		{#if !inPhoto && !painting && furnishing.rooms.length > 0 && data.furniture.length > 0 && drawingCm}
			<div class="furnishing">
				<div class="buttons">
					<button
						type="button"
						class="secondary"
						{@attach lands('furnish')}
						onclick={startFurnishing}
					>
						{m.furnish_start()}
					</button>
				</div>
			</div>
		{/if}
		{#if inPhoto}
			<RoomPhotoTools photos={roomPhotos} bind:chosen={selected} ondrawing={toDrawing} />
		{/if}
		{#if folding}
			<button
				type="button"
				class="link tap"
				aria-expanded={unfolded}
				onclick={() => (unfolded = !unfolded)}
			>
				{unfolded ? m.fit_photo_rest_hide() : m.fit_photo_rest()}
			</button>
		{/if}
		{#if looks.draft && !in3d}
			<!-- Left for another view with something that is not saved. -->
			<div class="ai pending">
				<p>{m.fit_look_pending()}</p>
				<button
					type="button"
					class="secondary"
					onclick={() => {
						looks.resumed = true;
						shows = '3d';
					}}
				>
					{m.fit_look_resume()}
				</button>
			</div>
		{/if}
		{#if in3d && !unsupported && !painting}
			<!-- Right under the picture, where it is seen without scrolling. -->
			<a
				class="button secondary share"
				href="{resolve('/(app)/listings/[id]/furniture/share', {
					id: data.listing.id
				})}?plan={data.open + 1}"
			>
				{m.model_share()}
			</a>
			<SunTools
				sun={homeSun}
				{rooms}
				{plan}
				{picture}
				windows={windows
					? windows.length > 0
						? 'found'
						: 'none'
					: asking || read.status === 'busy'
						? 'busy'
						: 'unread'}
				saved={data.scale?.north != null}
				onscale={data.scale ? null : changeScale}
				readNorth={reading?.north != null}
				mapUrl={externalMapUrl(data.listing)}
			/>
			<label class="from">
				{m.fit_3d_from()}
				<select
					disabled={!solidHome}
					value={view.where === null ? '' : String(view.where)}
					onchange={(event) => {
						const { value } = event.currentTarget;
						solidHome?.visit(value === '' ? null : Number(value));
					}}
				>
					<option value="">{m.fit_3d_above()}</option>
					{#each rooms as area, i (i)}
						<option value={String(i)}>{m.fit_3d_in({ room: area.name })}</option>
					{/each}
				</select>
			</label>
			<p class="muted small">
				{m.fit_3d_note()}
				{#if measured.some((side) => side.width || side.length)}{m.fit_3d_measured()}{/if}
				{#if data.ceiling}{m.fit_3d_ceiling()}{/if}
				{windows?.length ? m.fit_3d_windows() : m.fit_3d_no_windows()}
				{wayIn.doors.length > 0 ? m.fit_3d_doors() : m.fit_3d_no_doors()}
			</p>
		{/if}
		{#if in3d && !unsupported}
			<MaterialTools
				{looks}
				{plan}
				photos={data.photos.ad}
				title={listingName(data.listing)}
				where={view.where}
				onvisit={(to: number) => solidHome?.visit(to)}
				onstart={() => (selected = null)}
			/>
		{/if}
		<p class="saving small" role="status">
			{#if sync.failing && !told}{m.fit_unsaved()}{/if}
		</p>
		<div class="rooms" hidden={painting || (folding && !unfolded)}>
			{#if rooms.length > 0}
				{#if !in3d && !inPhoto}
					<label class="switch">
						<input type="checkbox" bind:checked={showRooms} />
						{m.fit_rooms_show()}
					</label>
				{/if}
				<details>
					<summary>{m.fit_rooms_list()}</summary>
					<ul>
						{#each rooms as area, i (i)}
							{@const done = measured[i] ? measuredText(measured[i]) : ''}
							<li>
								<span>{area.name}</span>
								<span class="of-room">
									{#if done}<span class="badge">{done}</span>{/if}
									<span class="muted">{roomSize(area, i)}</span>
								</span>
							</li>
						{/each}
					</ul>
				</details>
			{/if}
			<!-- Always here, so that a screen reader hears when AI is done. -->
			<div role="status">
				{#if rooms.length > 0}
					<p class="muted small">{data.rooms ? m.fit_rooms_yours() : m.fit_rooms_ai()}</p>
				{:else if read.status === 'busy'}
					<p class="muted">{m.fit_rooms_busy()}</p>
				{:else if read.status === 'failed' && data.ai}
					<p class="muted">{m.fit_rooms_failed()}</p>
				{:else if read.status === 'done'}
					<p class="muted">{m.fit_rooms_none()}</p>
				{/if}
			</div>
			{#if rooms.length > 0}
				{#if byMeasure}<p class="muted small">{m.fit_measured()}</p>{/if}
				{#if inDoubt}<p class="check">{m.fit_measure_doubt({ room: inDoubt })}</p>{/if}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a hash -->
				<a class="link tap" href={measureUrl}>
					{inDoubt
						? m.fit_measure_answer({ room: inDoubt })
						: data.measures.length > 0
							? m.fit_measure_change()
							: m.fit_measure_go()}
				</a>
			{/if}
			{#if rooms.length === 0}<p class="muted">{m.fit_later_rooms()}</p>{/if}
			{#if rooms.length === 0 && data.ai && read.status === 'failed' && read.again}
				<button type="button" class="link tap" onclick={askAgain}>
					{m.fit_ai_again()}
				</button>
			{/if}
			{#if read.status !== 'busy'}
				<button
					type="button"
					class="link tap"
					{@attach lands('rooms')}
					onclick={() => correct('rooms')}
				>
					{rooms.length > 0 ? m.fit_rooms_correct() : m.fit_rooms_draw()}
				</button>
			{/if}
		</div>
		{#if !in3d && !inPhoto}
			<div class="rooms">
				{#if drawn.length > 0}
					<label class="switch">
						<input type="checkbox" bind:checked={hideDrawn} />
						{m.fit_drawn_hide()}
					</label>
				{/if}
				<div role="status">
					{#if looking}
						<p class="muted small">{m.fit_drawn_busy()}</p>
					{:else if drawn.length > 0 && !data.cleared}
						<p class="muted small">{m.fit_drawn_ai()}</p>
					{/if}
				</div>
				{#if read.status !== 'busy' && !looking}
					<button
						type="button"
						class="link tap"
						{@attach lands('drawn')}
						onclick={() => correct('drawn')}
					>
						{drawn.length > 0 ? m.fit_drawn_correct() : m.fit_drawn_mark()}
					</button>
				{/if}
			</div>
		{/if}
		{#if !inPhoto && !painting}
			<p class="muted small">
				{m.fit_note()}
				{#if pieces.some(({ piece }) => hasBack(piece.name))}{m.fit_back()}{/if}
			</p>
		{/if}
		<button
			type="button"
			class="link tap"
			hidden={painting || (folding && !unfolded)}
			{@attach lands('scale')}
			onclick={changeScale}
		>
			{m.fit_scale_change()}
		</button>
	{/if}
	{@render furniture()}
	{#if printing.state === 'ready' && !furnishing.open}
		<section
			class="furniture-part"
			aria-labelledby="print-title"
			hidden={draft !== null || painting || (folding && !unfolded)}
		>
			<h2 id="print-title">{m.print_section()}</h2>
			<PrintFurnishing
				listingId={data.listing.id}
				signs={printing.signs}
				unplaced={printing.unplaced}
				unsaved={sync.failing}
				saved={() => sync.unsent === 0 || sync.settled()}
			/>
		</section>
	{/if}
{/snippet}

{#snippet scaleFirst()}
	<p>{m.fit_scale_first()}</p>
	<button type="button" class="link tap" onclick={toScale}>{m.fit_scale_go()}</button>
{/snippet}

{#snippet furniture()}
	<!-- Not while the rooms are corrected: the drawing does not show furniture then. -->
	<section
		class="furniture-part"
		aria-labelledby="furniture-title"
		hidden={draft !== null || painting || furnishing.open || (folding && !unfolded)}
	>
		<h2 id="furniture-title" tabindex="-1" bind:this={furnitureTitle}>{m.furniture_title()}</h2>
		<!-- The row and its button show it too; this is for those who listen. -->
		<p class="visually-hidden" role="status">{comingSaved}</p>
		{#if failedAt && formId !== editing}
			<p class="error" role="alert">
				{failedAt === 'gone' ? m.furniture_gone() : m.error_generic()}
			</p>
		{/if}
		{#if data.furniture.length === 0}
			<p>{m.furniture_empty()}</p>
		{:else}
			{#if hidden && !justAdded}{@render scaleFirst()}{/if}
			{#if canAsk && wayIn.doors.length > 0 && pieces.length > 0 && !wayIn.checking}
				<div class="check-all">
					<button
						type="button"
						class="secondary"
						aria-describedby="way-check-hint"
						onclick={() => (wayIn.checking = true)}
					>
						{m.way_check()}
					</button>
					<p class="muted small" id="way-check-hint">{m.way_check_hint()}</p>
				</div>
			{/if}
			<ul>
				{#each data.furniture as piece (piece.id)}
					{@const place = placeOf(piece.id)}
					<li>
						<div class="furniture">
							<p>
								<strong>{piece.name}</strong>
								<span class="muted">{pieceSize(piece)}</span>
								{#if piece.coming === false}
									<span class="muted not-coming">{m.furniture_not_coming()}</span>
								{/if}
								{#if canAsk && wayIn.levels.has(piece.id)}
									{@const level = wayIn.levels.get(piece.id)!}
									<span class="gets-in" class:good={level === 'ok'} class:bad={level === 'no'}>
										{m.way_row({ level: LEVEL[level]() })}
									</span>
								{/if}
							</p>
							<div class="buttons">
								{#if canAsk && place}
									<button
										type="button"
										class="link tap"
										aria-label={wayIn.levels.has(piece.id)
											? m.way_see_label({ name: piece.name })
											: m.way_title({ name: piece.name })}
										onclick={() => askAbout(piece.id)}
									>
										{wayIn.levels.has(piece.id) ? m.way_see() : m.way_show()}
									</button>
								{/if}
								{#if !measuring && !missing}
									<button
										type="button"
										class={place ? 'link tap' : 'secondary'}
										aria-label={place
											? m.fit_take_away_label({ name: piece.name })
											: m.fit_place_label({ name: piece.name })}
										onclick={() => (place ? takeAway(piece, place) : placeNew([piece.id]))}
									>
										{place ? m.fit_take_away() : m.fit_place()}
									</button>
								{/if}
								<button
									type="button"
									class="link tap"
									id="change-{piece.id}"
									aria-expanded={editing === piece.id}
									aria-label={m.furniture_edit_label({ name: piece.name })}
									onclick={() => (editing = editing === piece.id ? null : piece.id)}
								>
									{m.furniture_edit()}
								</button>
							</div>
						</div>
						{#if editing === piece.id}
							<div class="edit" id="edit-{piece.id}">
								<FurnitureForm
									{piece}
									{...problemsOf(piece.id)}
									submit={save}
									oncancel={() => closeEdit(piece.id)}
								/>
								{#if formId === piece.id && form && 'saveError' in form}
									<p class="error" role="alert">{m.error_generic()}</p>
								{/if}
								<!-- Saved at once, so apart from the name and size above. -->
								<form
									method="POST"
									action="?/coming"
									use:enhance={kept({
										reset: false,
										navigate: false,
										// A save moves the focus to the top of the page: back to the button.
										after: (type) => {
											if (failedAt === 'gone') return void dropGone();
											if (type !== 'success') return;
											void tick().then(() =>
												document
													.getElementById(`coming-change-${piece.id}`)
													?.focus({ preventScroll: true })
											);
										}
									})}
								>
									<input type="hidden" name="id" value={piece.id} />
									<input
										type="hidden"
										name="coming"
										value={piece.coming === false ? 'yes' : 'no'}
									/>
									<p class="muted small" id="coming-{piece.id}">{m.furniture_coming_hint()}</p>
									<button
										type="submit"
										class="secondary"
										id="coming-change-{piece.id}"
										aria-describedby="coming-{piece.id}"
									>
										{piece.coming === false ? m.furniture_coming_yes() : m.furniture_coming_no()}
									</button>
									{#if formId === piece.id && failedAt === 'coming'}
										<p class="error" role="alert">{m.error_generic()}</p>
									{/if}
								</form>
								<form
									method="POST"
									action="?/remove"
									use:enhance={confirmed(
										() => m.furniture_remove_confirm({ name: piece.name }),
										kept({
											navigate: false,
											after: (type) => {
												if (type !== 'success') return;
												void tick().then(() => furnitureTitle?.focus({ preventScroll: true }));
											}
										})
									)}
								>
									<input type="hidden" name="id" value={piece.id} />
									<button type="submit" class="danger">{m.furniture_remove()}</button>
									{#if formId === piece.id && failedAt === 'remove'}
										<p class="error" role="alert">{m.error_generic()}</p>
									{/if}
								</form>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<h3 tabindex="-1" bind:this={addTitle}>{m.furniture_add_title()}</h3>
		{#if form && 'added' in form && form.added}
			<p class="success" role="status">
				{form.added.ids.length > 1
					? m.furniture_added_many({ count: form.added.ids.length, name: form.added.name })
					: m.furniture_added({ name: form.added.name })}
			</p>
			{#if hidden}{@render scaleFirst()}{/if}
		{/if}
		{#if formId === 'new' && form && 'saveError' in form}
			<p class="error" role="alert">
				{form.saveError === 'full' ? m.furniture_full() : m.error_generic()}
			</p>
		{/if}
		{#key form && 'added' in form ? form.added : null}
			<FurnitureForm {...problemsOf('new')} submit={add} />
		{/key}
	</section>
{/snippet}

<section class="card" aria-labelledby="work-title" bind:this={card}>
	<PlanBoard
		bind:this={board}
		src={picture}
		alt={m.floor_plan_title()}
		bind:line
		{measuring}
		{settled}
		drawingCm={measuring ? null : drawingCm}
		pieces={measuring || draft ? [] : pieces}
		bind:selected
		bind:ratio
		bind:failed={missing}
		onmove={put}
		rooms={measuring ? [] : (draft ?? rooms)}
		measured={draft ? [] : measured}
		{showRooms}
		cleared={hideDrawn && drawn.length > 0
			? {
					src: `${resolve('/(app)/listings/[id]/plan-picture', { id: data.listing.id })}?${new URLSearchParams({ plan })}`,
					drawn
				}
			: null}
		correcting={!measuring && draft !== null}
		bind:room
		onroom={(i: number, area: Room) => {
			if (draft) draft[i] = area;
		}}
		model={in3d ? solid : inPhoto ? photo : undefined}
		still={inPhoto}
		slim={painting || furnishing.open}
		near={furnishing.open ? rooms[furnishing.room] : null}
		compact={furnishing.open}
		{more}
		way={showsWay ? wayIn.drawn : null}
		{head}
		{question}
		{answer}
		{turns}
		{tools}
	/>
</section>

{#if notice}
	<div
		class="undo-slip"
		class:raised={furnishing.open}
		role="status"
		onpointerenter={() => (noticeHeld = true)}
		onpointerleave={() => (noticeHeld = false)}
		onfocusin={() => (noticeHeld = true)}
		onfocusout={() => (noticeHeld = false)}
	>
		<span class="undo-text">{notice.text}</span>
		<button type="button" class="link" onclick={notice.undo}>
			{m.feed_undo()}
		</button>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={notice.close}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

<style>
	form {
		margin: 0;
	}

	form label {
		max-width: 16rem;
	}

	.check {
		font-weight: 700;
	}

	.saving {
		color: var(--color-error);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	/* As high as a thumb, also where only its text shows. */
	.buttons .link.tap {
		margin-block: 0;
	}

	.link.tap {
		justify-self: start;
	}

	/* Clear of the button that stays in reach while a room is furnished. */
	.undo-slip.raised {
		bottom: calc(var(--dock) + 4.25rem);
	}

	.named {
		flex: 1 1 7rem;
		overflow-wrap: anywhere;
	}

	/* The three buttons need a row of their own. */
	@media (max-width: 30rem) {
		.named {
			flex-basis: 100%;
		}
	}

	.from {
		max-width: 20rem;
	}

	.share {
		justify-self: start;
	}

	.building {
		display: grid;
		place-content: center;
		margin: 0;
		padding: 1rem;
		color: var(--color-drawing-room-text);
		text-align: center;
	}

	/* Seen against the card in the dark scheme too. */
	.shows {
		border-color: currentColor;
	}

	.shows[aria-pressed='true'] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}

	/* Said when it fills; until then it takes no row, but is there for screen readers. */
	div[role='status']:not(:has(*)),
	.saving:empty {
		position: absolute;
	}

	.ai {
		padding: 0.6rem 0.75rem;
		border: 1px dashed var(--color-keyline);
		border-radius: var(--radius);
	}

	.pending {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}

	.rooms,
	.furnishing {
		display: grid;
		gap: 0.5rem;
	}

	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.75rem;
	}

	.switch input {
		flex: none;
		width: 1.15em;
		height: 1.15em;
		margin: 0;
	}

	summary {
		padding-block: 0.7rem;
	}

	.rooms .link.tap {
		margin-block: 0;
	}

	.rooms li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 0.75rem;
		padding: 0.35rem 0;
	}

	.of-room {
		min-width: 0;
		margin-left: auto;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0 0.6rem;
	}

	/* A part of the same card: the furniture is put on the drawing above, or beside it. */
	.furniture-part {
		display: grid;
		gap: 0.75rem;
		margin-top: 0.75rem;
		padding-top: 1.25rem;
		border-top: 1px dashed var(--color-keyline);
	}

	.rooms[hidden],
	.link[hidden],
	.furniture-part[hidden] {
		display: none;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
		padding: 0.6rem 0;
	}

	li + li {
		border-top: 1px dashed var(--color-keyline);
	}

	.furniture {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	.furniture p {
		overflow-wrap: anywhere;
	}

	/* A line of its own, so that the buttons stay where the other rows have them. */
	.not-coming,
	.gets-in {
		display: block;
	}

	.gets-in {
		font-weight: 700;
	}

	.gets-in.good {
		color: var(--color-success);
	}

	.gets-in.bad {
		color: var(--color-error);
	}

	.check-all {
		display: grid;
		justify-items: start;
		gap: 0.35rem;
	}

	.edit {
		display: grid;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}
</style>
