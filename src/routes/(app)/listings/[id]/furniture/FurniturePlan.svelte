<script lang="ts">
	import AiMark from '#lib/ai-work/AiMark.svelte';
	import AiWorking from '#lib/ai-work/AiWorking.svelte';
	import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		drawingWidthCm,
		firstPlace,
		LINE_CM,
		lengthInCm,
		lineShare,
		MAX_ROOMS,
		MIN_LINE,
		roomAt,
		turned,
		unlikelyWidth,
		type Place,
		type Point,
		type Room
	} from '#lib/furniture.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { newDrawn } from '#lib/plan-clear.ts';
	import { openingsKey, parseKeptOpenings } from '#lib/kept-openings.ts';
	import { layoutKey, parseKeptLayout } from '#lib/kept-layout.ts';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { kept, saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
	import { atRest } from '#lib/motion/at-rest.ts';
	import { cameByLink } from '#lib/nav/opened-from.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { correctPlan, measuredText, roomLabels, sizeText } from '#lib/plan-measure.ts';
	import { turnIf, turnMaterials, turnState } from '#lib/plan-mirror.ts';
	import { firstView, hasBack, homeModel, type Line } from '#lib/plan-model.ts';
	import { leftOut, marksOf, type Way } from '#lib/plan-openings.ts';
	import { furnishingOf } from '#lib/plan-print.ts';
	import type { ReadingState } from '#lib/plan-reading.ts';
	import { externalMapUrl } from '#lib/map/pins.ts';
	import FurnishTools from './FurnishTools.svelte';
	import { Furnishing } from './furnishing.svelte.ts';
	import PrintFurnishing from '#lib/move-plan/PrintFurnishing.svelte';
	import Fold from '../Fold.svelte';
	import { HomeSun } from './home-sun.svelte.ts';
	import LooksState from './LooksState.svelte';
	import MaterialTools from './MaterialTools.svelte';
	import NorthPicture from './NorthPicture.svelte';
	import NorthTools from './NorthTools.svelte';
	import { placeSync } from './place-sync.svelte.ts';
	import PlanBoard from './PlanBoard.svelte';
	import PlanInput from './PlanInput.svelte';
	import { Openings } from './openings.svelte.ts';
	import OpeningTools from './OpeningTools.svelte';
	import RoomPhoto from './RoomPhoto.svelte';
	import { RoomLooks } from './room-looks.svelte.ts';
	import { RoomPhotos } from './room-photos.svelte.ts';
	import RoomPhotoTools from './RoomPhotoTools.svelte';
	import SunTools from './SunTools.svelte';
	import { HomeOutside } from './home-outside.svelte.ts';
	import ViewTools from './ViewTools.svelte';
	import PhotoSuggestions from './PhotoSuggestions.svelte';
	import { land, PlanPhotos, turning } from './plan-photos.svelte.ts';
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

	/** Rooms, windows, doors and the balcony while they are corrected; the rest of the page follows them. */
	const openings: Openings = new Openings({
		rooms: () => savedRooms,
		windows: () => savedWindows ?? [],
		doors: () => savedDoors,
		said: () => data.doors,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		model: modelOf
	});

	/** What photos of the home show that the drawing does not. */
	const planPhotos = new PlanPhotos(
		openings,
		untrack(() => ({
			listing: data.listing.id,
			plan,
			mirrored: data.mirrored,
			ai: () => data.ai,
			photos: () => data.photos
		}))
	);
	onDestroy(() => planPhotos.close());
	let mirrorer = $state<HTMLFormElement>();
	/** Everything on the drawing is turned, so what is not saved cannot come along. */
	async function mirrorByPhoto() {
		if (openings.unsaved && !confirm(m.fit_rooms_discard())) return;
		openings.stop();
		await tick();
		turning.plan = plan;
		mirrorer?.requestSubmit();
	}

	/** What the keyboard's place moves to when the view it was in is replaced. */
	let goal: 'measure' | 'pieces' | 'choose' | 'furnish' | 'used' | null = null;
	const lands = (name: typeof goal) => (node: HTMLElement) => {
		if (goal !== name) return;
		goal = null;
		node.focus({ preventScroll: true });
	};

	const metres = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { maximumFractionDigits: 1 });

	/** Known from when the scale was saved, so that the page has its height before the drawing is here. */
	let ratio = $state<number | null>(untrack(() => data.scale?.ratio ?? null));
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

	/** What the server answers about the drawing is as on the landlord's: turned here when it is mirrored. */
	const turnDrawing = untrack(() => turnIf(data.mirrored));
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
		asked =
			answer && answer.status !== 'busy'
				? turnDrawing<ReadingState>(answer, turnState)
				: { status: 'failed', again: true };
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
	const seeking = $derived(asking && (!reading?.windows || !reading.wardrobes));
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
		if (answer?.status === 'done') asked = turnDrawing<ReadingState>(answer, turnState);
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
	const savedRooms = $derived(data.rooms ?? reading?.rooms ?? []);
	/** As they are being corrected. */
	const drawnRooms = $derived(openings.rooms ?? savedRooms);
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
		`${resolve('/(app)/listings/[id]/viewing', { id: data.listing.id })}?step=measure${inDoubt ? '&answer' : ''}`
	);
	const wardrobes = $derived(reading?.wardrobes ?? []);
	/** The household's own windows and doors count before the AI's. */
	const savedWindows = $derived(data.own.windows ?? reading?.windows ?? null);
	const savedDoors = $derived(data.own.doors ?? reading?.doors ?? []);
	const windows = $derived(openings.windows ?? savedWindows);
	const doors = $derived(openings.doors ?? savedDoors);
	/** What the floors, walls and kitchen are made of in 3D. */
	const looks = new RoomLooks({
		listing: untrack(() => data.listing.id),
		plan: untrack(() => plan),
		turn: (answer) => turnDrawing(answer, turnMaterials),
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
	/** The drawing's own furniture while it is corrected; null otherwise. */
	let draft = $state<Room[] | null>(null);
	let room = $state<number | null>(null);

	/** The draft as it was opened: AI may find more while it is drawn on. */
	let began = $state('');
	/** Corrections that would be lost by leaving. */
	const drawnUnsaved = $derived(draft !== null && JSON.stringify(draft) !== began);
	beforeNavigate((navigation) => {
		if (!drawnUnsaved && !openings.unsaved && !looks.unsaved && !homeSun.unsaved) return;
		// Closing the tab or a full page load: the browser asks on its own.
		if (
			navigation.type === 'leave' ||
			!confirm(
				drawnUnsaved
					? m.fit_drawn_leave()
					: openings.unsaved
						? m.opening_leave()
						: looks.unsaved
							? m.fit_look_leave()
							: m.sun_north_leave()
			)
		)
			navigation.cancel();
	});

	/** A correction is done: up to the picture that shows it. */
	function toPicture() {
		void tick().then(() => {
			title?.focus({ preventScroll: true });
			toCard();
		});
	}
	function correctDrawn() {
		shows = 'drawing';
		draft = drawn.map((area) => ({ ...area }));
		began = JSON.stringify(draft);
		room = null;
		selected = null;
		toCard();
	}
	let undoOpening = $state<HTMLButtonElement>();
	/** It is said at the picture, where the page has gone to show it. */
	let savedOpenings = $state(false);
	function correctOpenings(atPicture = true) {
		savedOpenings = false;
		shows = 'drawing';
		selected = null;
		openings.start();
		if (atPicture) toPicture();
	}
	/** The same correction, at its part about photos. */
	function compareWithPhotos() {
		correctOpenings(false);
		void tick().then(() => {
			const part = document.getElementById('photos-title')?.closest('section');
			const first = part?.querySelector('button');
			first?.focus({ preventScroll: true });
			first?.scrollIntoView({ block: 'end' });
		});
	}
	/** There are photos to compare it with, and AI to do it. */
	const comparable = $derived(data.ai && (data.photos.ad.length > 0 || data.photos.own.length > 0));
	function stopOpenings() {
		if (openings.unsaved && !confirm(m.fit_rooms_discard())) return;
		openings.stop();
		toPicture();
	}
	/** What is not saved yet is kept in the browser, so that a page loaded again has it. */
	const openingsAt = untrack(() => openingsKey(data.listing.id, plan));
	let openingsRead = $state(false);
	$effect(() => {
		if (openingsRead || !drawingCm || !ratio) return;
		openingsRead = true;
		untrack(() => {
			try {
				const kept = parseKeptOpenings(sessionStorage.getItem(openingsAt));
				if (!kept || measuring || draft || openings.open) return;
				openings.start(kept);
				if (openings.open) shows = 'drawing';
			} catch {
				// Storage is turned off.
			}
		});
	});
	$effect(() => {
		if (!openingsRead) return;
		const { kept } = openings;
		try {
			if (kept) sessionStorage.setItem(openingsAt, JSON.stringify(kept));
			else sessionStorage.removeItem(openingsAt);
		} catch {
			// As above.
		}
	});
	/** The home as the page shows it, with other rooms, doors and windows. */
	function modelOf(rooms: Room[], doors: Point[], windows: Line[]) {
		if (!ratio) return null;
		const line = data.scale ?? reading?.scale ?? null;
		const plan = correctPlan(rooms, data.measures, line, ratio);
		return plan.drawingCm
			? homeModel(plan.rooms, doors, plan.drawingCm, ratio, wardrobes, windows)
			: null;
	}
	function addDrawn() {
		if (!draft || draft.length >= MAX_ROOMS) return;
		draft.push(newDrawn(m.fit_drawn_new(), draft, rooms));
		room = draft.length - 1;
	}
	function stopCorrecting() {
		if (drawnUnsaved && !confirm(m.fit_rooms_discard())) return;
		draft = null;
		toPicture();
	}
	function removeDrawn() {
		if (!draft || room === null) return;
		draft.splice(room, 1);
		goal = 'choose';
		room = null;
	}
	/** What is not sent yet would be lost: the page is then as good as new, with all of it turned. */
	const mirror: SubmitFunction = async (input) => {
		if (!(await sync.settled())) {
			saveFailure.show(m.form_not_sent());
			return input.cancel();
		}
		return kept({ reset: false, navigate: false })(input);
	};
	let turnedByPhoto = $state(false);
	/** It has just been mirrored: up to the picture that shows it. */
	const turnedOver = $derived(form !== null && 'mirrored' in form);
	$effect(() => {
		if (!turnedOver) return;
		// A photo said so: what else is wrong can first be seen now.
		const byPhoto = turning.plan === plan;
		turning.plan = null;
		if (byPhoto) turnedByPhoto = true;
		untrack(byPhoto && comparable ? compareWithPhotos : toPicture);
	});
	const saveDrawn: SubmitFunction = (input) => {
		hideDrawn = true;
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type !== 'success') return;
				draft = null;
				toPicture();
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
		return kept({
			reset: false,
			navigate: false,
			after: (type) => {
				if (type !== 'success') return;
				correcting = fixing = false;
				// The view had already changed, and SvelteKit then let go of the focus.
				toPicture();
			}
		})(input);
	};
	function changeScale() {
		line = savedLine();
		length = savedLength();
		offer();
		goal = 'measure';
		correcting = true;
		toCard();
	}
	const scaleProblem = $derived(form && 'scaleProblem' in form ? form.scaleProblem : null);

	const sync = untrack(() =>
		placeSync(
			resolve('/(app)/listings/[id]/furniture', { id: data.listing.id }),
			plan,
			data.mirrored
		)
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
		!measuring && !draft && !openings.open && !missing && drawingCm !== null && rooms.length > 0
	);
	const in3d = $derived(has3d && shows === '3d');
	const inPhoto = $derived(has3d && shows === 'photo');
	const roomPhotos = new RoomPhotos({
		listing: untrack(() => data.listing.id),
		// The marks of the other way round are of other walls.
		plan: untrack(() => (data.mirrored ? `${plan} mirrored` : plan)),
		picture: untrack(() => picture),
		mirrored: untrack(() => data.mirrored),
		photos: () => data.photos,
		rooms: () => rooms,
		drawingCm: () => drawingCm,
		ratio: () => ratio,
		pieces: () => pieces
	});
	/** Whether the chosen piece can be carried in, and the doors as the household measured them. */
	const wayIn = new WayIn({
		doors: () => doors,
		saved: () => openings.said ?? data.doors,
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
	/** What is really outside the windows, once it is known where the home is and how it is turned. */
	const homeOutside = new HomeOutside({
		listing: () => data.listing,
		north: () => homeSun.north,
		shown: () => in3d && !unsupported
	});
	onDestroy(() => homeOutside.close());
	/** What is on no wall, and so not in 3D. */
	const leftOver = $derived.by(() => {
		const home = homeSun.home;
		if (!home || openings.open) return '';
		const { windows: lost, doors: shut } = leftOut(home, windows ?? [], doors);
		return [
			lost.length > 0 && m.opening_missing_windows({ count: lost.length }),
			shut.length > 0 && m.opening_missing_doors({ count: shut.length })
		]
			.filter(Boolean)
			.join(' ');
	});
	/** What the landlord's picture does not show, or shows where it no longer is. */
	const marks = $derived.by(() => {
		if (!drawingCm || !ratio || measuring || draft) return [];
		const read = {
			windows: reading?.windows ?? [],
			doors: reading?.doors ?? [],
			rooms: reading?.rooms ?? []
		};
		const now = { windows: windows ?? [], doors, rooms: drawnRooms };
		const all = marksOf(read, now, homeSun.home?.passages ?? [], { drawingCm, ratio });
		// While they are corrected, what there is can be moved and is drawn for that.
		if (!openings.open) return all;
		const asked = planPhotos.mark;
		return [...all.filter(({ gone }) => gone), ...(asked ? [asked] : [])];
	});
	const turningNorth = $derived(homeSun.turning !== null);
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
	/** The arrows that move the chosen piece on the drawing are shown. */
	let more = $state(false);
	/** Pieces are moved on the drawing, also when that is not what is shown. */
	function move() {
		more = true;
		shows = 'drawing';
		void board?.showMoves();
	}
	let moveButton = $state<HTMLButtonElement>();
	function doneMoving() {
		more = false;
		void tick().then(() => moveButton?.focus({ preventScroll: true }));
	}
	let chosenCard = $state<HTMLElement>();
	/** A tap chose a piece: what can be done with it is not left under the tabs. */
	function pick(id: string | null) {
		const isNew = id !== null && id !== selected;
		selected = id;
		// A mouse may already be dragging it.
		if (!isNew || !matchMedia('(pointer: coarse)').matches) return;
		void tick().then(() =>
			chosenCard
				?.querySelector('.buttons')
				?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' })
		);
	}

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

	/** What was looked at, for a page that is loaded again (`+page.svelte`). */
	export const looksAt = () => ({
		plan,
		shows,
		photo: roomPhotos.key,
		view: $state.snapshot(view),
		pieces: rows.pieces,
		known: data.furniture.map(({ id }) => id)
	});
	export function lookAgain(at: ReturnType<typeof looksAt>) {
		if (at.plan !== plan) return;
		shows = at.shows;
		// The same room, unless the home has changed since.
		if (at.view && (at.view.where === null || rooms[at.view.where])) view = at.view;
		rows.pieces = at.pieces;
		// Back from the list of furniture with a new piece, by the arrow or the phone's own way.
		added = data.furniture.some(({ id }) => !at.known.includes(id) && !placeOf(id));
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
	let board = $state<{
		startAim: () => Promise<void>;
		tell: () => void;
		focusPiece: (id: string) => void;
		showMoves: () => Promise<void>;
	}>();
	function turn(id: string, place: Place, by: number) {
		shift(id, { ...place, turn: turned(place.turn, by) });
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

	/** The last move or turn, which can be undone while its piece is chosen. */
	let changed = $state.raw<{
		id: string;
		place: Place;
		from: unknown[];
		when: number;
	} | null>(null);
	/** Where the piece that is being dragged stood. */
	let before: { id: string; place: Place } | null = null;
	/** Steps with the arrows this close are undone together. */
	const ROW_MS = 1_500;
	function shift(id: string, place: Place, done = true) {
		const was = before?.id === id ? before.place : placeOf(id);
		before = done || !was ? null : { id, place: was };
		const last = changed;
		put(id, place, done);
		if (!done || !was) return;
		if (was.x === place.x && was.y === place.y && was.turn === place.turn) {
			changed = last;
			return;
		}
		const when = performance.now();
		const isSameRow =
			last?.id === id &&
			when - last.when < ROW_MS &&
			last.from.every((one, i) => one === within[i]);
		changed = { id, place: isSameRow ? last.place : was, from: within, when };
	}
	const undoable = $derived(
		changed?.id === selected && changed?.from.every((one, i) => one === within[i])
	);
	let turnButton = $state<HTMLButtonElement>();
	function undoMove() {
		if (!changed) return;
		put(changed.id, changed.place);
		board?.tell();
		void tick().then(() => turnButton?.focus({ preventScroll: true }));
	}

	function put(id: string, place: Place | null, done = true) {
		changed = null;
		// A suggestion can be changed before it is used, and is not saved until then.
		if (furnishing.put(id, place)) return;
		moved[id] = place;
		wayIn.moving = !done;
		if (done) sync.put(id, place);
	}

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

	const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	function toCard() {
		card?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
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
	const canAsk = $derived(has3d && !turningNorth && !furnishing.open);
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
		toCard();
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

	const pieceSize = ({ width_cm, depth_cm, height_cm }: (typeof data.furniture)[number]) =>
		`${[width_cm, depth_cm, ...(height_cm ? [height_cm] : [])].join(' × ')} cm`;

	/** Which rows are open. Nothing is on the drawing yet, or a member comes from adding: the furniture. */
	const rows = $state({
		pieces: untrack(
			() =>
				page.url.searchParams.has('pieces') ||
				(data.furniture.length > 0 && data.places.length === 0)
		),
		view: false,
		fix: false,
		share: false
	});
	/** One thing is worked on, so the rows are put aside. */
	const working = $derived(
		missing ||
			measuring ||
			draft !== null ||
			openings.open ||
			painting ||
			turningNorth ||
			folding ||
			furnishing.open
	);
	const furnitureUrl = $derived(
		`${resolve('/(app)/us/furniture')}?home=${data.listing.id}&plan=${data.open + 1}`
	);
	const shareUrl = $derived(
		`${resolve('/(app)/listings/[id]/furniture/share', { id: data.listing.id })}?plan=${data.open + 1}`
	);
	const canPrint = $derived(printing.state === 'ready');
	const canShare = $derived(has3d && !unsupported);
	/** Whose word the drawing is, which every size on the page rests on. */
	const fixAnswer = $derived(
		byMeasure ? m.fix_answer_measured() : data.rooms ? m.fix_answer_yours() : m.fix_answer_ai()
	);

	/** Rooms whose name had no space on the first picture could not be gone into, so they are listed. */
	let named = $state<number | null>(null);
	let listsRooms = $state<boolean | null>(null);
	$effect(() => {
		if (listsRooms === null && named !== null && view.where === null)
			listsRooms = named < rooms.length;
	});

	/** A piece was added since the drawing was last seen: to where it is put out. */
	let added = $state(false);
	afterNavigate(({ type }) => {
		if (type === 'link' && page.url.searchParams.has('pieces')) added = true;
		// By the list's link to the drawing, which is a step back: not to where one was on the page.
		else if (cameByLink() && !added) scrollTo(0, 0);
	});
	let piecesFold = $state<{ show: (field?: string) => Promise<void> }>();
	$effect(() => {
		// The drawing has its height, so the row stays where it is gone to.
		if (!added || !ratio || !piecesFold) return;
		added = false;
		void atRest().then(async () => {
			// The newest is last; when all are out, the row itself.
			await piecesFold?.show('li:last-child [data-place]');
			document.activeElement?.scrollIntoView({ block: 'nearest' });
		});
	});
	/** From the list to the picture, where the piece is marked. */
	function choose(id: string) {
		selected = id;
		void tick().then(() => board?.focusPiece(id));
		toCard();
	}

	/** Like the other corrections: in the picture's place, and back to it. */
	function changeNorth() {
		if (!data.scale) return changeScale();
		selected = null;
		homeSun.turn();
		toPicture();
	}
	function doneNorth() {
		homeSun.turning = null;
		toPicture();
	}

	/** What can be put out at once: all that is not on the drawing yet. */
	const waiting = $derived(data.furniture.filter(({ id }) => !placeOf(id)).map(({ id }) => id));

	/** How it went for all of the pieces, said first in the list, as the list is higher than a phone. */
	let wayAll = $state<HTMLElement>();
	const wayAllText = $derived.by(() => {
		if (!wayIn.checking || !canAsk) return '';
		if (wayIn.next) return m.way_all_busy();
		const of = (level: string) =>
			pieces
				.filter(({ piece }) => wayIn.levels.get(piece.id) === level)
				.map(({ piece }) => piece.name);
		const [no, tight, total] = [of('no'), of('tight'), wayIn.levels.size];
		const list = (names: string[]) => new Intl.ListFormat(getLocale()).format(names);
		if (total === 0) return m.way_all_none();
		if (no.length + tight.length === 0)
			return total === 1 ? m.way_all_ok_one() : m.way_all_ok({ total });
		return [
			no.length > 0 && m.way_all_no({ count: no.length, total, names: list(no) }),
			tight.length > 0 && m.way_all_tight({ names: list(tight) })
		]
			.filter(Boolean)
			.join(' ');
	});
	function checkAll() {
		wayIn.checking = true;
		void tick().then(() => {
			wayAll?.focus({ preventScroll: true });
			wayAll?.scrollIntoView({ block: 'nearest' });
		});
	}
	let materialTools = $state<{ start: () => void }>();
	function changeLooks() {
		if (in3d) return materialTools?.start();
		looks.correct(null);
		looks.resumed = true;
		selected = null;
		shows = '3d';
	}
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
				<p><AiMark /><strong>{m.fit_ai_scale()}</strong> {m.fit_ai_scale_check()}</p>
			{:else if read.status === 'busy'}
				<div class="ai"><AiWorking text={m.fit_ai_busy()} long /></div>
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
				<button type="button" class="link tap" onclick={askAgain}>
					<AiMark />{m.fit_ai_again()}
				</button>
			{/if}
			{#if !settled}
				<p>{suggested ? m.fit_scale_adjust() : m.fit_scale_how()}</p>
			{/if}
		{/if}
	{:else if turningNorth}
		<h2 id="work-title" tabindex="-1" bind:this={title}>{m.sun_north_title()}</h2>
		<p>{m.sun_north_how()}</p>
	{:else if draft}
		<h2
			id="work-title"
			tabindex="-1"
			bind:this={title}
			{@attach (node: HTMLElement) => node.focus({ preventScroll: true })}
		>
			{m.fit_drawn_title()}
		</h2>
		{#if !missing}<p>{m.fit_drawn_how()}</p>{/if}
	{:else if openings.open}
		<h2 id="work-title" tabindex="-1" bind:this={title}>{m.opening_title()}</h2>
		{#if !missing}<p>{m.opening_how()}</p>{/if}
	{:else}
		<!-- The page says it already: only for those who listen, and for the keyboard's place. -->
		<h2 id="work-title" class:visually-hidden={!furnishing.open} tabindex="-1" bind:this={title}>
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
		<div class="told" role="status">
			{#if data.mirrored && !inPhoto && !in3d}<p class="muted small">{m.fit_mirrored()}</p>{/if}
			{#if turnedOver && !data.mirrored}<p class="success">{m.fix_mirror_undone()}</p>{/if}
			{#if savedOpenings}<p class="success">{m.opening_saved()}</p>{/if}
		</div>
		{#if turnedOver}{@render mirrorForm(m.feed_undo())}{/if}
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
				{:else if sync.failing}
					<p class="error">{m.fit_unsaved()}</p>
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
				outside={homeOutside.seen}
				{drawingCm}
				{ratio}
				{pieces}
				looks={looks.looks}
				kitchen={looks.kitchen}
				ceiling={data.ceiling}
				{measured}
				busy={looks.read.status === 'busy' ? 'looks' : seeking ? 'windows' : null}
				current={looks.draft ? looks.room : null}
				near={furnishing.open ? furnishing.room : null}
				bind:selected={() => selected, pick}
				bind:view
				bind:unsupported
				bind:named
				onturn={turnById}
				ondrawing={toDrawing}
			/>
		{:catch}
			<p role="status">{m.fit_3d_failed()}</p>
		{/await}
	{/if}
{/snippet}

{#snippet north()}
	<NorthPicture sun={homeSun} {picture} mirrored={data.mirrored} />
{/snippet}

{#snippet photo()}
	<RoomPhoto photos={roomPhotos} bind:chosen={selected} />
{/snippet}

{#snippet suggestions()}
	<PhotoSuggestions
		photos={planPhotos}
		{openings}
		all={roomPhotos.all}
		onadjust={() => void board?.startAim()}
		onmirror={() => void mirrorByPhoto()}
		turned={turnedByPhoto}
	/>
{/snippet}

{#snippet mirrorForm(text: string)}
	<form method="POST" action="?/mirror" use:enhance={mirror}>
		<input type="hidden" name="plan" value={plan} />
		<input type="hidden" name="mirror" value={data.mirrored ? '' : '1'} />
		<button type="submit" class="link tap">{text}</button>
	</form>
{/snippet}

{#snippet question()}
	{#if openings.canUndo}
		<button
			type="button"
			class="link tap"
			bind:this={undoOpening}
			onclick={() => {
				const asked = planPhotos.left;
				openings.undo();
				// The button is away when there is no more to undo.
				if (planPhotos.left > asked) void land();
				else if (!openings.canUndo) void tick().then(() => title?.focus({ preventScroll: true }));
				board?.tell();
			}}
		>
			{m.feed_undo()}
		</button>
	{/if}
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

{#snippet turns(where: string, arrows: Snippet)}
	<!-- Turning a piece changes nothing about the way in, so the answer has the room. -->
	{#if !measuring && !draft && !openings.open && !missing && !painting && !turningNorth && !showsWay}
		{#if chosen}
			{@const { piece, place } = chosen}
			{@const moving = more && !in3d && !inPhoto}
			<div class="chosen" role="group" aria-label={piece.name} bind:this={chosenCard}>
				<div class="which">
					<p>
						<strong>{piece.name}</strong>
						<span class="muted">
							{[pieceSize(piece), piece.choice === 'buy' && m.furniture_wanted()]
								.filter(Boolean)
								.join(' · ')}
						</span>
					</p>
					{#if undoable}
						<button
							type="button"
							class="link tap"
							aria-label={m.fit_moved_undo_label({ name: piece.name })}
							onclick={undoMove}
						>
							{m.feed_undo()}
						</button>
					{/if}
				</div>
				{#if moving}{@render arrows()}{/if}
				<div class="buttons">
					<button
						type="button"
						class="secondary"
						bind:this={turnButton}
						onclick={() => turn(piece.id, place, 90)}
					>
						{m.fit_turn()}
					</button>
					{#if moving}
						<button type="button" class="secondary" onclick={() => turn(piece.id, place, 15)}>
							{m.fit_turn_little()}
						</button>
						<button type="button" class="secondary" onclick={doneMoving}>
							{m.fit_move_done()}
						</button>
					{:else}
						<!-- Under a photo there is a way to the drawing already. -->
						{#if !inPhoto}
							<button type="button" class="secondary" bind:this={moveButton} onclick={move}>
								{m.fit_move_piece()}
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
					{/if}
				</div>
				{#if where && (!furnishing.open || more)}<p>{where}</p>{/if}
			</div>
		{:else if !inPhoto && !furnishing.open && data.furniture.length > 0 && (!in3d || !unsupported)}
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
		{:else if openings.open}
			<button type="button" class="secondary" onclick={stopOpenings}>{m.fit_cancel()}</button>
		{/if}
	{:else if measuring}
		<form class="spread" method="POST" action="?/scale" use:enhance={saveScale}>
			<PlanInput {plan} />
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
			<div class="bar buttons">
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
							correcting = false;
							line = savedLine();
							length = savedLength();
							toPicture();
						}}
					>
						{m.fit_cancel()}
					</button>
				{/if}
			</div>
			{#if !data.scale}<p class="muted small">{m.fit_later_scale()}</p>{/if}
		</form>
	{:else if draft}
		<form class="spread" method="POST" action="?/cleared" use:enhance={saveDrawn}>
			<PlanInput {plan} />
			<input type="hidden" name="pieces" value={JSON.stringify(draft)} />
			{#if room !== null && draft[room]}
				<button type="button" class="link tap" onclick={removeDrawn}>
					{m.fit_drawn_remove({ name: draft[room].name })}
				</button>
			{:else}
				<p class="muted" tabindex="-1" {@attach lands('choose')}>
					{draft.length > 0 ? m.fit_drawn_choose() : m.fit_drawn_none()}
				</p>
			{/if}
			{#if form && 'clearedProblem' in form && form.clearedProblem}
				<p class="error" role="alert">{m.error_generic()}</p>
			{/if}
			<div>
				<button type="button" class="secondary" onclick={addDrawn}>
					{m.fit_drawn_add()}
				</button>
			</div>
			<div class="bar buttons">
				<button type="submit">{m.fit_drawn_save()}</button>
				<button type="button" class="secondary" onclick={stopCorrecting}>
					{m.fit_cancel()}
				</button>
			</div>
		</form>
	{:else if openings.open}
		<OpeningTools
			{openings}
			{plan}
			size={(area: Room) => roomSize(area)}
			onaim={() => void board?.startAim()}
			onstop={stopOpenings}
			onsaved={() => {
				planPhotos.keep();
				openings.stop();
				savedOpenings = true;
				toPicture();
			}}
			onremoved={() => void tick().then(() => undoOpening?.focus({ preventScroll: true }))}
			onback={() => (planPhotos.waiting = false)}
			left={planPhotos.left}
			waiting={planPhotos.waiting}
			suggestions={openings.hasWalls && comparable ? suggestions : undefined}
		/>
	{:else if turningNorth}
		<NorthTools sun={homeSun} {plan} mapUrl={externalMapUrl(data.listing)} ondone={doneNorth} />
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
		{#if inPhoto}
			<RoomPhotoTools photos={roomPhotos} bind:chosen={selected} ondrawing={toDrawing} />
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
		{#if in3d && !unsupported}
			<MaterialTools
				bind:this={materialTools}
				{looks}
				{plan}
				photos={data.photos.ad}
				title={listingName(data.listing)}
				where={view.where}
				onvisit={(to: number) => solidHome?.visit(to)}
				onstart={() => (selected = null)}
				onstop={toPicture}
			/>
		{/if}
		<p class="saving small" role="status">
			<!-- Without a photo it is said above the picture. -->
			{#if sync.failing && !tells}{m.fit_unsaved()}{/if}
		</p>
		{#if !working}
			{#if in3d && !unsupported && listsRooms}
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
			{/if}
			{@render needsRooms()}
			{#if data.furniture.length === 0}
				<div class="first">
					<p>{m.furniture_empty()}</p>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
					<a class="button" href={furnitureUrl}>{m.furniture_go()}</a>
				</div>
			{:else if !inPhoto && furnishing.rooms.length > 0 && drawingCm}
				<div class="first">
					<button type="button" {@attach lands('furnish')} onclick={startFurnishing}>
						{m.furnish_start()}
					</button>
				</div>
			{/if}
			{#if pieces.length > 0 && !inPhoto}<p class="muted small">{m.fit_watch()}</p>{/if}
			<div class="rows">
				{#if in3d && !unsupported}
					<!-- The sun is on while its row is open. -->
					<Fold row title={m.sun_title()} answer={m.sun_answer()} bind:open={homeSun.on}>
						<SunTools
							sun={homeSun}
							{rooms}
							{plan}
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
							onturn={changeNorth}
						/>
					</Fold>
					<Fold row title={m.view_title()} answer={homeOutside.answer} bind:open={rows.view}>
						<ViewTools
							outside={homeOutside}
							inAd={data.floorInAd}
							isInside={view.where !== null}
							onscale={data.scale ? null : changeScale}
							onturn={changeNorth}
						/>
					</Fold>
				{/if}
				{#if data.furniture.length > 0}
					<Fold
						row
						title={m.fit_pieces_title()}
						answer={m.fit_pieces_answer({ placed: pieces.length, total: data.furniture.length })}
						bind:open={rows.pieces}
						bind:this={piecesFold}
					>
						{@render furniture()}
					</Fold>
				{/if}
				<Fold
					row
					title={m.fix_title()}
					answer={rooms.length > 0 ? fixAnswer : m.fix_answer_scale()}
					alert={inDoubt ? m.fit_measure_doubt({ room: inDoubt }) : leftOver || null}
					bind:open={rows.fix}
				>
					{@render fixes()}
				</Fold>
				{#if canPrint || canShare}
					<Fold
						row
						title={canPrint && canShare
							? m.share_plan_title()
							: canPrint
								? m.share_plan_print()
								: m.model_share()}
						answer={canPrint && canShare
							? m.share_plan_answer()
							: canPrint
								? m.share_plan_answer_print()
								: m.model_share_lede()}
						bind:open={rows.share}
					>
						<div class="row">
							{#if printing.state === 'ready'}
								<PrintFurnishing
									listingId={data.listing.id}
									signs={printing.signs}
									unplaced={printing.unplaced}
									unsaved={sync.failing}
									saved={() => sync.unsent === 0 || sync.settled()}
								/>
							{/if}
							{#if canShare}
								<div class="needs">
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
									<a class="button secondary" href={shareUrl}>{m.model_share()}</a>
									{#if canPrint}<p class="muted small">{m.model_share_lede()}</p>{/if}
								</div>
							{/if}
						</div>
					</Fold>
				{/if}
			</div>
		{/if}
	{/if}
{/snippet}

{#snippet needsRooms()}
	<!-- Always here, so that a screen reader hears when AI is done. -->
	<div class="of-rooms" role="status">
		{#if rooms.length === 0}
			{#if read.status === 'busy'}
				<AiWorking text={m.fit_rooms_busy()} long />
			{/if}
			<p>
				{read.status === 'failed' && data.ai
					? m.fit_rooms_failed()
					: read.status === 'done'
						? m.fit_rooms_none()
						: ''}
				{m.fit_later_rooms()}
			</p>
		{/if}
	</div>
	<!-- Also while AI reads: what the member draws wins over what it finds. -->
	{#if rooms.length === 0}
		<div class="needs">
			<button type="button" class="secondary" onclick={() => correctOpenings()}>
				{m.fit_rooms_draw()}
			</button>
			{#if data.ai && read.status === 'failed' && read.again}
				<button type="button" class="link tap" onclick={askAgain}>
					<AiMark />{m.fit_ai_again()}
				</button>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet fixes()}
	<div class="row">
		<ul class="fixes">
			{#if rooms.length > 0}
				<li>
					<h3>{m.opening_title()}</h3>
					<p class="muted small">
						{#if leftOver}{leftOver}{:else if data.rooms || data.own.windows || data.own.doors}{m.fix_plan_yours()}{:else}<AiMark
							/>{m.fix_plan_ai()}{/if}
					</p>
					<button type="button" class="link tap" onclick={() => correctOpenings()}>
						{m.fix_plan_correct()}
					</button>
					{#if comparable}
						<button type="button" class="link tap" onclick={compareWithPhotos}>
							<AiMark />{m.photos_title()}
						</button>
					{/if}
					{#if !in3d && !inPhoto}
						<label class="switch">
							<input type="checkbox" bind:checked={showRooms} />
							{m.fit_rooms_show()}
						</label>
					{/if}
					<details class="rooms">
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
				</li>
				<li>
					<h3>{m.fix_measures()}</h3>
					<p class="muted small">{byMeasure ? m.fit_measured() : m.fix_measures_none()}</p>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
					<a class="tap" href={measureUrl}>
						{inDoubt
							? m.fit_measure_answer({ room: inDoubt })
							: data.measures.length > 0
								? m.fit_measure_change()
								: m.fit_measure_go()}
					</a>
				</li>
			{/if}
			<li>
				<h3>{m.fix_scale()}</h3>
				{#if data.scale && drawingCm && !byMeasure}
					<p class="muted small">
						{m.fix_scale_line({
							length: lengthText(data.scale.length_cm),
							width: metres(drawingCm)
						})}
					</p>
				{/if}
				<button type="button" class="link tap" onclick={changeScale}>
					{m.fit_scale_change()}
				</button>
			</li>
			{#if rooms.length > 0}
				<li>
					<h3>{m.fix_mirror()}</h3>
					<p class="muted small">{data.mirrored ? m.fix_mirror_on() : m.fix_mirror_off()}</p>
					{@render mirrorForm(data.mirrored ? m.fix_mirror_back() : m.fix_mirror_do())}
					{#if form && 'mirrorProblem' in form}
						<p class="error" role="alert">{m.error_generic()}</p>
					{/if}
				</li>
			{/if}
			<li>
				<h3>{m.fix_drawn()}</h3>
				{#if drawn.length > 0 && !in3d && !inPhoto}
					<label class="switch">
						<input type="checkbox" bind:checked={hideDrawn} />
						{m.fit_drawn_hide()}
					</label>
				{/if}
				<div role="status">
					{#if looking}
						<div class="muted small"><AiWorking text={m.fit_drawn_busy()} /></div>
					{:else if drawn.length > 0 && !data.cleared}
						<p class="muted small"><AiMark />{m.fit_drawn_ai()}</p>
					{/if}
				</div>
				<button type="button" class="link tap" onclick={correctDrawn}>
					{drawn.length > 0 ? m.fit_drawn_correct() : m.fit_drawn_mark()}
				</button>
			</li>
			{#if canShare}
				{#if looks.choices.length > 0}
					<li>
						<h3>{m.fix_looks()}</h3>
						<LooksState {looks} onstart={changeLooks} />
					</li>
				{/if}
				<li>
					<h3>{m.fix_north()}</h3>
					<p class="muted small">
						{#if homeSun.north?.by === 'drawing'}<AiMark />{/if}{homeSun.north?.by === 'member'
							? m.sun_north_yours()
							: homeSun.north?.by === 'drawing'
								? m.sun_north_drawing()
								: homeSun.north
									? m.sun_north_balcony()
									: m.fix_north_none()}
					</p>
					<button type="button" class="link tap" onclick={changeNorth}>
						{m.sun_north_change()}
					</button>
				</li>
			{/if}
		</ul>
		<p class="muted small">
			{m.fit_note()}
			{#if pieces.some(({ piece }) => hasBack(piece.name))}{m.fit_back()}{/if}
		</p>
		{#if canShare}
			<p class="muted small">
				{m.fit_3d_note()}
				{#if measured.some((side) => side.width || side.length)}{m.fit_3d_measured()}{/if}
				{#if data.ceiling}{m.fit_3d_ceiling()}{/if}
				{windows?.length
					? data.own.windows
						? m.fit_3d_windows_yours()
						: m.fit_3d_windows()
					: m.fit_3d_no_windows()}
				{#if windows?.length}{m.fit_3d_windows_high()}{/if}
				{wayIn.doors.length > 0
					? data.own.doors
						? m.fit_3d_doors_yours()
						: m.fit_3d_doors()
					: m.fit_3d_no_doors()}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet furniture()}
	<div class="row">
		<div class="way-all" role="status" tabindex="-1" bind:this={wayAll}>
			{#if wayAllText}<p>{wayAllText}</p>{/if}
		</div>
		{#if waiting.length > 1}
			<div>
				<button type="button" class="secondary" onclick={() => placeNew(waiting)}>
					{m.fit_place_all({ count: waiting.length })}
				</button>
			</div>
		{/if}
		<ul>
			{#each data.furniture as piece (piece.id)}
				{@const place = placeOf(piece.id)}
				<li>
					<div class="furniture">
						<p>
							{#if place && !inPhoto}
								<!-- In 3D names can lie over each other: here each piece is a line of its own. -->
								<button
									type="button"
									class="link tap name"
									aria-pressed={selected === piece.id}
									onclick={() => choose(piece.id)}
								>
									{piece.name}
								</button>
							{:else}
								<strong>{piece.name}</strong>
							{/if}
							<span class="muted">{pieceSize(piece)}</span>
							{#if piece.choice === 'buy'}
								<span class="muted not-owned">{m.furniture_wanted()}</span>
							{/if}
							{#if canAsk && wayIn.levels.has(piece.id)}
								{@const level = wayIn.levels.get(piece.id)!}
								<span class="gets-in" class:good={level === 'ok'} class:bad={level === 'no'}>
									{m.way_row({ level: LEVEL[level]() })}
								</span>
							{/if}
						</p>
						<div class="buttons">
							{#if canAsk && place && wayIn.levels.has(piece.id)}
								<button
									type="button"
									class="link tap"
									aria-label={m.way_see_label({ name: piece.name })}
									onclick={() => askAbout(piece.id)}
								>
									{m.way_see()}
								</button>
							{/if}
							<button
								type="button"
								class={place ? 'link tap' : 'secondary'}
								data-place={place ? undefined : ''}
								aria-label={place
									? m.fit_take_away_label({ name: piece.name })
									: m.fit_place_label({ name: piece.name })}
								onclick={() => (place ? takeAway(piece, place) : placeNew([piece.id]))}
							>
								{place ? m.fit_take_away() : m.fit_place()}
							</button>
						</div>
					</div>
				</li>
			{/each}
		</ul>
		{#if canAsk && wayIn.doors.length > 0 && pieces.length > 0 && !wayIn.checking}
			<div class="check-all">
				<button
					type="button"
					class="secondary"
					aria-describedby="way-check-hint"
					onclick={checkAll}
				>
					{m.way_check()}
				</button>
				<p class="muted small" id="way-check-hint">{m.way_check_hint()}</p>
			</div>
		{/if}
		{#if data.leftBehind > 0}
			<p class="muted">{m.fit_left_behind({ count: data.leftBehind })}</p>
		{/if}
		<p>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, with a query -->
			<a class="tap" href={furnitureUrl}>{m.furniture_change()}</a>
		</p>
	</div>
{/snippet}

<!-- For a yes to what a photo suggests, which stands inside another form. -->
<form method="POST" action="?/mirror" hidden use:enhance={mirror} bind:this={mirrorer}>
	<input type="hidden" name="plan" value={plan} />
	<input type="hidden" name="mirror" value={data.mirrored ? '' : '1'} />
</form>

<section class="card" aria-labelledby="work-title" bind:this={card}>
	<PlanBoard
		bind:this={board}
		src={picture}
		alt={m.floor_plan_title()}
		bind:line
		{measuring}
		{settled}
		reading={data.ai && !draft && (read.status === 'busy' || looking)}
		found={reading !== null && !draft && (rooms.length > 0 || settled)}
		drawingCm={measuring ? null : drawingCm}
		pieces={measuring || draft || openings.open ? [] : pieces}
		bind:selected={() => selected, pick}
		bind:ratio
		bind:failed={missing}
		onmove={shift}
		rooms={measuring ? [] : (draft ?? rooms)}
		measured={draft ? [] : measured}
		showRooms={showRooms && !openings.open}
		mirrored={data.mirrored}
		things={openings.open ? openings.things : null}
		bind:thing={openings.chosen}
		onthing={(id: string, to: Point, done: boolean) => openings.move(id, to, done)}
		note={openings.isCut
			? m.opening_balcony_cut()
			: openings.thing?.kind === 'balcony' && openings.walls.now < 0
				? m.opening_balcony_off()
				: ''}
		onstretch={(id: string, corner: 0 | 1, to: Point, done: boolean) =>
			openings.stretch(id, corner, to, done)}
		onstep={(id: string, way: Way, cm: number, done: boolean) => openings.step(id, way, cm, done)}
		canstep={(id: string, way: Way, cm: number) => openings.canStep(id, way, cm)}
		{marks}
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
		model={turningNorth ? north : in3d ? solid : inPhoto ? photo : undefined}
		slim={painting || turningNorth || furnishing.open || planPhotos.mark !== null}
		stays={in3d && !unsupported && homeSun.on}
		near={furnishing.open ? rooms[furnishing.room] : null}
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
	.told {
		display: grid;
		gap: 0.25rem;
	}

	.told:empty,
	.told:not(:has(p)) {
		display: none;
	}

	form {
		margin: 0;
	}

	form label {
		max-width: 16rem;
	}

	/* Its parts lie among the tools, so that its bar follows from the picture down. */
	.spread {
		display: contents;
	}

	form > .bar.buttons {
		display: flex;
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

	.of-rooms {
		display: grid;
		gap: 0.5rem;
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
		background: color-mix(in srgb, currentColor 22%, transparent);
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

	.chosen,
	.first,
	.needs {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		overflow-wrap: anywhere;
	}

	/* The piece has a frame of its own, as what is chosen on the picture has. */
	.chosen {
		padding: 0.75rem;
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	/* Seen against the card in the dark scheme too. */
	.chosen,
	.chosen :global(.secondary) {
		border-color: color-mix(in srgb, var(--color-keyline) 85%, var(--color-text));
	}

	/* The way to undo has a place, so that nothing moves when it comes. */
	.which {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		min-height: 2.75rem;
		margin-block: -0.6rem;
	}

	.which .link.tap {
		flex: none;
		margin-block: 0;
	}

	.chosen .buttons {
		gap: 0.5rem;
	}

	.chosen .buttons button {
		flex: 1 1 auto;
		padding-inline: 0.5rem;
	}

	.first > :is(button, a) {
		text-align: center;
	}

	.needs > :is(button, .button) {
		justify-self: start;
	}

	/* The page's rows run from edge to edge of the card, as on the home's own page. */
	.rows {
		margin: 0.25rem -1rem -1rem;
	}

	.rows :global(.part) {
		padding: 0;
		border-top: 1px solid var(--color-border);
	}

	/* Nothing sticks out of the row, which would cut it off while it opens. */
	.rows :global(.part > :is(summary, .detail)) {
		margin: 0;
	}

	.rows :global(.part > .detail) {
		padding: 0.75rem 1rem;
	}

	@media (min-width: 64rem) {
		.rows {
			margin: 0.25rem 0 0;
		}

		.rows :global(.part > :is(summary, .detail)) {
			padding-inline: 0;
		}
	}

	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}

	/* One thing to correct: its name, where it comes from, and the way to change it. */
	.fixes > li {
		display: grid;
		justify-items: start;
		gap: 0.25rem;
	}

	.fixes > li:first-child {
		padding-top: 0;
	}

	.fixes h3 {
		font-size: 1rem;
	}

	.fixes details {
		justify-self: stretch;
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

	.row :is(a, button).tap,
	.needs .link.tap {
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
		align-items: first baseline;
		justify-content: space-between;
		gap: 0.25rem 0.75rem;
	}

	.name {
		position: relative;
		font-size: inherit;
		font-weight: 700;
		text-align: start;
	}

	/* As wide as a thumb, also for a short name. */
	.name::after {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		min-width: 2.75rem;
	}

	.way-all {
		font-weight: 700;
	}

	.way-all:focus {
		outline: none;
	}

	.furniture p {
		overflow-wrap: anywhere;
	}

	/* A line of its own, so that the buttons stay where the other rows have them. */
	.not-owned,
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
</style>
