<script lang="ts">
	import { onDestroy, tick, untrack, type Snippet } from 'svelte';
	import { browser } from '$app/env';
	import {
		gapsTo,
		byDrawing,
		movedRoom,
		reach,
		OUTSIDE,
		resizedRoom,
		roomAt,
		turned,
		type Furniture,
		type Place,
		type Point,
		type Room
	} from '#lib/furniture.ts';
	import { armAt, cornerParts, cornerPath, isCornerSofa } from '#lib/corner-sofa.ts';
	import { around, inside, pieceUnder, placeLabels, twoRows } from '#lib/plan-labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ClearedPlan from './ClearedPlan.svelte';
	import { measuredText, sizeText, type CorrectedPlan } from '#lib/plan-measure.ts';
	import { hasBack, shapeOf } from '#lib/plan-model.ts';
	import type { Mark, Way as Step } from '#lib/plan-openings.ts';
	import type { Thing } from './openings.svelte.ts';
	import type { WayOn } from './way-in.svelte.ts';

	/**
	 * The drawing with the measuring line, the furniture, or the rooms to correct
	 * on it (spec 7.21). Everything on it is a button laid over the picture, so it can be
	 * dragged with a finger or a mouse, or moved with the arrow keys. What is chosen is
	 * also moved without dragging: by a tap on the drawing, or with the arrows under it.
	 */
	let {
		src,
		alt,
		line = $bindable(),
		measuring,
		drawingCm,
		pieces,
		selected = $bindable(),
		ratio = $bindable(),
		rooms = [],
		measured = [],
		showRooms = true,
		correcting = false,
		room = $bindable(null),
		failed = $bindable(false),
		settled = false,
		reading = false,
		found = false,
		cleared = null,
		mirrored = false,
		things = null,
		thing = $bindable(null),
		marks = [],
		model,
		slim = false,
		stays = false,
		near = null,
		more = false,
		way = null,
		head,
		question,
		answer,
		turns,
		tools,
		onmove,
		onroom,
		onthing,
		onstretch,
		note = '',
		onstep,
		canstep
	}: {
		src: string;
		alt: string;
		/** The two ends of the measuring line. */
		line: [Point, Point];
		measuring: boolean;
		/** How wide the drawing is in reality; null before the scale is known. */
		drawingCm: number | null;
		pieces: { piece: Furniture; place: Place }[];
		selected: string | null;
		/** The drawing's width over its height; null until it has loaded. */
		ratio: number | null;
		/** A piece is somewhere else; `done` once it is let go of. */
		onmove: (id: string, place: Place, done: boolean) => void;
		/** Drawn under the furniture with their size, once the scale is known. */
		rooms?: Room[];
		/** Which sides of each room are measured in the home, so that their size can be trusted. */
		measured?: CorrectedPlan['measured'];
		showRooms?: boolean;
		/** The rooms can be moved and resized, and the furniture is put aside. */
		correcting?: boolean;
		/** Which room is chosen while correcting. */
		room?: number | null;
		/** The drawing did not load, so nothing can be put on it. */
		failed?: boolean;
		/** What is on the drawing only waits for a yes: no buttons to move it with. */
		settled?: boolean;
		/** AI reads the drawing: a light goes over it, under everything that can be used meanwhile. */
		reading?: boolean;
		/** It found something, so its light ends with a last way down. */
		found?: boolean;
		/** Furniture that is drawn on it already and is hidden; `src` is the app's own address for the drawing. */
		cleared?: { src: string; drawn: Room[] } | null;
		/**
		 * The drawing is shown left to right, which all that is put on it is already. Its text then
		 * reads backwards, so the rooms' names are shown in place of their sizes.
		 */
		mirrored?: boolean;
		/** Rooms, windows, doors and the balcony while they are corrected; the furniture is put aside. */
		things?: Thing[] | null;
		/** Which of them is chosen, by its id. */
		thing?: string | null;
		/** What the household has corrected, and what is no longer true, over the landlord's picture. */
		marks?: Mark[];
		/** Shown in the drawing's place: the home in 3D. Things are moved on the drawing only. */
		model?: Snippet;
		/** What is beside the picture is worked on, so on a phone it is lower and stays in view. */
		slim?: boolean;
		/** The home in 3D stays in view on a phone, at its usual height, while what is under it goes by. */
		stays?: boolean;
		/** The room that is worked on: on a phone the drawing shows it as large as it can. */
		near?: Room | null;
		/** The arrows that move the chosen piece, shown when they are asked for. */
		more?: boolean;
		/**
		 * How the chosen piece is carried in: numbered doors and one marked place. What moves
		 * things is put aside meanwhile.
		 */
		way?: WayOn | null;
		/** Above the drawing. */
		head: Snippet;
		/** A question about the chosen piece, beside what enlarges the drawing, so that it never moves. */
		question?: Snippet;
		/** Its answer, before what moves things. */
		answer?: Snippet;
		/** The chosen piece, right under the picture: where it stands, and the arrows, go in it. */
		turns?: Snippet<[where: string, arrows: Snippet]>;
		/** Under the drawing, or beside it on a wide screen, after the buttons that move things. */
		tools: Snippet;
		onroom?: (index: number, room: Room) => void;
		/** Goes to the wall nearest `to`; a room goes to `to` itself. */
		onthing?: (id: string, to: Point, done: boolean) => void;
		/** A corner of a room or a balcony is somewhere else. */
		onstretch?: (id: string, corner: 0 | 1, to: Point, done: boolean) => void;
		/** What is the matter with the chosen thing, said right under the drawing. */
		note?: string;
		/** One press on an arrow: along its wall, or to the next one. */
		onstep?: (id: string, way: Step, cm: number, done: boolean) => void;
		/** Whether an arrow leads anywhere. */
		canstep?: (id: string, way: Step, cm: number) => boolean;
	} = $props();

	let board = $state<HTMLElement>();
	let view = $state<HTMLElement>();
	let boardPx = $state(0);
	let drawingHigh = $state(0);
	let enlarged = $state(false);
	/** How many times larger than usual an enlarged drawing is. */
	let zoom = $state(2);
	let frame = $state<HTMLElement>();
	let retryButton = $state<HTMLButtonElement>();
	let attempt = $state(0);
	/** The picture is here; its shape can be known before that. */
	let loaded = $state(false);

	const isArea = ({ kind }: Thing) => kind === 'room' || kind === 'balcony';
	/** Something is being dragged: the light stands still meanwhile. */
	let dragging = $state(false);

	type Paper = { left: number; top: number; right: number; bottom: number };
	const NO_PAPER: Paper = { left: 0, top: 0, right: 0, bottom: 0 };
	/** So much is free outside the home's walls while a balcony is moved, in cm. */
	const SPARE_CM = 220;
	/** And so much outside what reaches out of the drawing; more where it may be made larger. */
	const MARGIN_CM = { still: 25, moving: 60 };
	/** How much empty paper the drawing needs on each side, as shares of it. */
	const needed = $derived.by((): Paper => {
		if (!ratio || !drawingCm) return NO_PAPER;
		const shape = ratio;
		const cm = drawingCm;
		const boxes = [
			...(things ?? []).filter(isArea).map(({ box }) => box),
			...(showRooms ? rooms : []),
			...pieces.map(({ piece, place: { x, y, turn } }) => {
				const half = reach(piece, turn, cm, shape);
				return { x1: x - half.x, y1: y - half.y, x2: x + half.x, y2: y + half.y };
			})
		];
		const isMoving = things?.some(({ kind }) => kind === 'balcony') ?? false;
		const margin = isMoving ? MARGIN_CM.moving : MARGIN_CM.still;
		const walls = isMoving
			? (things ?? []).filter(({ kind }) => kind === 'room').map(({ box }) => box)
			: [];
		/** From the edge of what there is, and from the walls, to the paper's edge. */
		const side = (out: number[], from: number[], share: number) => {
			const far = Math.max(0, ...out);
			const spare = from.length > 0 ? Math.max(...from) + SPARE_CM * share : 0;
			return Math.min(OUTSIDE, Math.max(spare, far > 0 ? far + margin * share : 0));
		};
		const [across, down] = [1 / cm, shape / cm];
		return {
			left: side(boxes.map(({ x1 }) => -x1), walls.map(({ x1 }) => -x1), across), // prettier-ignore
			top: side(boxes.map(({ y1 }) => -y1), walls.map(({ y1 }) => -y1), down), // prettier-ignore
			right: side(boxes.map(({ x2 }) => x2 - 1), walls.map(({ x2 }) => x2 - 1), across), // prettier-ignore
			bottom: side(boxes.map(({ y2 }) => y2 - 1), walls.map(({ y2 }) => y2 - 1), down) // prettier-ignore
		};
	});
	/** It stays as it is while something is dragged, or the drawing would move under the finger. */
	let paper = $state.raw(NO_PAPER);
	$effect.pre(() => {
		if (!dragging) paper = needed;
	});
	const sheet = $derived({
		across: 1 + paper.left + paper.right,
		down: 1 + paper.top + paper.bottom
	});
	/** Keeps a point on what is shown: the drawing and the paper around it. */
	const onSheet = ({ x, y }: Point): Point =>
		byDrawing({
			x: Math.min(1 + paper.right, Math.max(-paper.left, x)),
			y: Math.min(1 + paper.bottom, Math.max(-paper.top, y))
		});

	/** One centimetre in reality, in pixels on the screen. */
	const px = $derived(drawingCm ? boardPx / drawingCm : 0);
	/** How much larger than usual the text is, for the labels that must fit. */
	const text = $derived(
		boardPx ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 : 1
	);
	/** A finger needs this much to hit a small piece. */
	const TOUCH_PX = 44;
	/** Windows and doors that lie close to each other reach less far. */
	const REACH_PX = 32;
	/** How thick a window or a door is drawn, and its frame. */
	const THICK_PX = 8;
	const FRAME_PX = 2;
	const CROSS_PX = 14;
	/** Each room, window, door and balcony with its size, and how far a finger may miss it. */
	const marked = $derived.by(() => {
		if (!things || !ratio) return [];
		const shape = ratio;
		const all = things.map((one) => {
			const { x1, y1, x2, y2 } = one.box;
			const least = isArea(one) ? 0 : THICK_PX;
			return {
				one,
				x: ((x1 + x2) / 2) * boardPx,
				y: ((y1 + y2) / 2 / shape) * boardPx,
				w: Math.max(least, Math.abs(x2 - x1) * boardPx),
				h: Math.max(least, (Math.abs(y2 - y1) * boardPx) / shape)
			};
		});
		return all.map((it) => {
			if (isArea(it.one)) return { ...it, across: 0, down: 0 };
			const gaps = all
				.filter((other) => other !== it && !isArea(other.one))
				.map((other) =>
					Math.max(
						Math.abs(other.x - it.x) - (other.w + it.w) / 2,
						Math.abs(other.y - it.y) - (other.h + it.h) / 2
					)
				);
			const far = Math.min(TOUCH_PX, Math.max(REACH_PX, THICK_PX + Math.min(...gaps)));
			const reach = (size: number) => Math.min(0, (size - far) / 2) - FRAME_PX;
			return { ...it, across: reach(it.w), down: reach(it.h) };
		});
	});

	/** Reads the drawing's shape, also when it had loaded before the page woke up. */
	function shape(photo: HTMLImageElement) {
		const read = () => {
			loaded = true;
			if (photo.naturalWidth > 0) ratio = photo.naturalWidth / photo.naturalHeight;
			if (retried) focusAfter(() => frame);
			retried = false;
		};
		if (photo.complete) {
			read();
			if (photo.naturalWidth === 0) missing();
		}
		photo.addEventListener('load', read);
		return () => photo.removeEventListener('load', read);
	}

	/** The button that was pressed goes away while the drawing is asked for again. */
	let retried = false;
	function focusAfter(find: () => HTMLElement | undefined) {
		void tick().then(() => {
			if (document.activeElement === document.body) find()?.focus({ preventScroll: true });
		});
	}
	function missing() {
		failed = true;
		loaded = false;
		ratio = null;
		if (retried) focusAfter(() => retryButton);
		retried = false;
	}
	function retry() {
		failed = false;
		attempt += 1;
		retried = true;
	}

	/**
	 * Twice the size, or more when the home is a small part of the drawing, as on
	 * a PDF's page. Around what is chosen, else the home, else what was seen.
	 */
	async function enlarge() {
		if (!view) return;
		if (near && isNear && !enlarged) return approach(near);
		const seen = {
			x: ((view.scrollLeft + view.clientWidth / 2) / view.scrollWidth) * sheet.across - paper.left,
			y: ((view.scrollTop + view.clientHeight / 2) / view.scrollHeight) * sheet.down - paper.top
		};
		// Where the piece is stopped says more than where it is to stand.
		let around = settled ? seen : (way?.marks.at(-1)?.at ?? held?.at ?? seen);
		if (!enlarged) {
			const [left, right] = [
				Math.min(...rooms.map(({ x1 }) => x1)),
				Math.max(...rooms.map(({ x2 }) => x2))
			];
			zoom =
				rooms.length > 0 ? Math.min(4, Math.max(2, (0.95 * sheet.across) / (right - left))) : 2;
			if (!held && rooms.length > 0) {
				const top = Math.min(...rooms.map(({ y1 }) => y1));
				const bottom = Math.max(...rooms.map(({ y2 }) => y2));
				around = { x: (left + right) / 2, y: (top + bottom) / 2 };
			}
		}
		enlarged = !enlarged;
		await tick();
		centre(around);
		// Another view may have taken the drawing's place.
		if (!view) return;
		// A larger drawing pushes what moves things down: up with it all, so that both show.
		if (enlarged && frame && moveBox && moveBox.getBoundingClientRect().bottom > innerHeight - 80) {
			view.scrollIntoView({ block: 'start' });
		}
	}

	function centre({ x, y }: Point) {
		if (!view) return;
		view.scrollLeft = ((x + paper.left) / sheet.across) * view.scrollWidth - view.clientWidth / 2;
		view.scrollTop = ((y + paper.top) / sheet.down) * view.scrollHeight - view.clientHeight / 2;
	}
	/** As `.slim`: where the drawing is lower, so that its pieces would be too small to tap. */
	const NARROW = '(max-width: 63.99rem)';
	async function approach({ x1, x2, y1, y2 }: Room) {
		if (!view || !ratio) return;
		const high = parseFloat(getComputedStyle(view).maxHeight) - 2;
		const wide = Math.min(view.clientWidth / sheet.across, (high * ratio) / sheet.down);
		const across = view.clientWidth / ((x2 - x1) * wide);
		const down = (high * ratio) / ((y2 - y1) * wide);
		// Some of what is around it, so that one sees where in the home it is.
		zoom = Math.min(6, Math.max(1, 0.85 * Math.min(across, down)));
		enlarged = true;
		await tick();
		centre({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
	}
	let isNear = false;
	$effect(() => {
		const room = near;
		if (room && view && ratio && matchMedia(NARROW).matches) {
			isNear = true;
			untrack(() => void approach(room));
		} else if (!room && isNear) {
			isNear = false;
			enlarged = false;
		}
	});
	/** An enlarged drawing goes to the marked place when the way is asked for. */
	const showsWay = $derived(way !== null);
	$effect(() => {
		if (!showsWay) return;
		untrack(() => {
			const at = way?.marks.at(-1)?.at;
			if (enlarged && at) centre(at);
		});
	});
	/** The marks on the way follow the text's size only as far as the drawing has room for them. */
	const markSize = $derived(Math.max(1 / text, Math.min(1, boardPx / (320 * text))));

	/** The marks on the way as there is room for them: none hides a door's number or another's text. */
	const wayMarks = $derived.by(() => {
		if (!way || !ratio) return [];
		const high = boardPx / ratio;
		const rem = 16 * text * markSize;
		const taken: { x: number; y: number }[] = [];
		return way.marks.map((mark) => {
			// Right beside a door it is that door which is marked.
			const near = way.doors.findIndex(
				({ x, y }) => Math.hypot((x - mark.at.x) * boardPx, (y - mark.at.y) * high) < 1.3 * rem
			);
			const door = mark.door ?? (near < 0 ? null : near);
			const at = door === null ? mark.at : way.doors[door];
			const free = (above: boolean) => {
				const y = at.y * high + (above ? -1.4 : 1.4) * rem;
				const x = at.x * boardPx;
				return [
					...taken,
					...way.doors.map((other) => ({ x: other.x * boardPx, y: other.y * high }))
				]
					.filter((_, i) => i < taken.length || i - taken.length !== door)
					.every(
						(other, i) =>
							Math.abs(other.x - x) > (i < taken.length ? 5.2 : 3.2) * rem ||
							Math.abs(other.y - y) > 1.5 * rem
					);
			};
			const wanted = at.y > 0.85;
			const above = free(wanted) || !free(!wanted) ? wanted : !wanted;
			taken.push({ x: at.x * boardPx, y: at.y * high + (above ? -1.4 : 1.4) * rem });
			return { ...mark, door, at, above };
		});
	});

	/** How long the light takes on its last way down, and a little more for what it finds there. */
	const LAST_MS = 900;
	/** The light goes down once more and leaves what AI found behind it. */
	let ending = $state(false);
	/** What was there already does not come again. */
	let had = { rooms: false, line: false };
	let fresh = $state({ rooms: false, line: false });
	let wasReading = false;
	$effect.pre(() => {
		if (reading) {
			had = { rooms: rooms.length > 0, line: settled };
			wasReading = true;
			ending = false;
		} else if (wasReading) {
			wasReading = false;
			if (!found) return;
			ending = true;
			fresh = { rooms: !had.rooms, line: !had.line };
		}
	});
	$effect(() => {
		if (!ending) return;
		const timer = setTimeout(() => (ending = false), LAST_MS + 300);
		return () => clearTimeout(timer);
	});

	/** This near the edge of an enlarged drawing, it scrolls along with what is dragged. */
	const EDGE_PX = 44;
	const SCROLL_PX = 10;

	/** Follows a finger or mouse from where it took hold, so nothing jumps to it. */
	function drag(from: () => Point, move: (to: Point, done: boolean) => void) {
		return (event: PointerEvent & { currentTarget: HTMLElement }) => {
			if (event.button !== 0 || !event.isPrimary || !board) return;
			const node = event.currentTarget;
			const start = from();
			const [x0, y0] = [event.clientX, event.clientY];
			const within = board;
			const box = within.getBoundingClientRect();
			let moved = false;
			let last: PointerEvent = event;
			let frameId = 0;
			node.setPointerCapture(event.pointerId);
			/** Measured on the drawing, which may have scrolled since the finger took hold. */
			const at = () => {
				const now = within.getBoundingClientRect();
				return onSheet({
					x: start.x + (last.clientX - now.left - (x0 - box.left)) / box.width,
					y: start.y + (last.clientY - now.top - (y0 - box.top)) / box.height
				});
			};
			const follow = () => {
				frameId = 0;
				if (!view || !moved || !enlarged) return;
				const edge = view.getBoundingClientRect();
				const towards = (at: number, from: number, to: number) =>
					at < from + EDGE_PX ? -SCROLL_PX : at > to - EDGE_PX ? SCROLL_PX : 0;
				const [left, top] = [view.scrollLeft, view.scrollTop];
				view.scrollLeft += towards(last.clientX, edge.left, edge.right);
				view.scrollTop += towards(last.clientY, edge.top, edge.bottom);
				if (view.scrollLeft === left && view.scrollTop === top) return;
				move(at(), false);
				frameId = requestAnimationFrame(follow);
			};
			const onpointermove = (now: PointerEvent) => {
				last = now;
				// A tap that trembles is still a tap.
				if (!moved && Math.hypot(now.clientX - x0, now.clientY - y0) < 4) return;
				moved = true;
				dragging = true;
				move(at(), false);
				if (!frameId) frameId = requestAnimationFrame(follow);
			};
			const end = (now: PointerEvent) => {
				cancelAnimationFrame(frameId);
				dragging = false;
				node.removeEventListener('pointermove', onpointermove);
				node.removeEventListener('pointerup', end);
				node.removeEventListener('pointercancel', end);
				if (now.type === 'pointerup') last = now;
				// The phone took the finger over: back to where it was.
				if (moved) move(now.type === 'pointerup' ? at() : start, true);
				if (moved) tell();
			};
			node.addEventListener('pointermove', onpointermove);
			node.addEventListener('pointerup', end);
			node.addEventListener('pointercancel', end);
		};
	}

	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1]
	};

	/** The arrow keys: a small step, or a longer one with Shift. */
	function step(event: KeyboardEvent, from: Point, share: number): Point | null {
		const way = ARROWS[event.key];
		if (!way || !ratio) return null;
		event.preventDefault();
		const by = share * (event.shiftKey ? 5 : 1);
		return onSheet({ x: from.x + way[0] * by, y: from.y + way[1] * by * ratio });
	}

	function pieceKey(event: KeyboardEvent, id: string, place: Place) {
		if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey && !event.altKey) {
			selected = id;
			onmove(id, { ...place, turn: turned(place.turn, event.shiftKey ? 15 : 90) }, true);
			tell();
			return;
		}
		const to = step(event, place, 5 / (drawingCm ?? 1000));
		if (!to) return;
		selected = id;
		onmove(id, { ...to, turn: place.turn }, true);
		tell();
	}

	const metres = (cm: number) =>
		(cm / 100).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
	const sizeOf = (of: Room, i?: number) =>
		drawingCm && ratio
			? sizeText(of, drawingCm, ratio, i === undefined ? undefined : measured[i])
			: '';
	const isMeasured = (i: number) => Boolean(measured[i] && measuredText(measured[i]));
	/** A room's size as it stands on the drawing: a tick says that it is measured. */
	const sizeLabel = (area: Room, i: number) =>
		`${isMeasured(i) ? '✓ ' : ''}${mirrored || isMovedTo(i) ? area.name : sizeOf(area, i)}`;
	/** The drawing has another name, or none, where a balcony has been moved to. */
	const isMovedTo = (i: number) => marks.some(({ room }) => room === i);
	/** What the marks on the drawing mean: only those that are there. */
	const key = $derived.by(() => {
		const has = (
			kind: Mark['kind'],
			of: { kind: Thing['kind']; gone?: boolean; left?: boolean }[]
		) => of.some((one) => one.kind === kind && !one.gone && !one.left);
		const rows = things
			? [
					has('window', things) && { sign: 'window', text: m.opening_key_window() },
					has('door', things) && { sign: 'door', text: m.opening_key_door() },
					has('balcony', things) && { sign: 'balcony', text: m.opening_add_balcony() },
					things.some(({ left }) => left) && { sign: 'left', text: m.opening_key_left() }
				]
			: [
					has('window', marks) && { sign: 'window', text: m.opening_key_window_yours() },
					has('door', marks) && { sign: 'door', text: m.opening_key_door_yours() },
					has('balcony', marks) && { sign: 'balcony', text: m.opening_key_balcony_yours() }
				];
		return [
			...rows,
			marks.some(({ gone, asked }) => gone && !asked) && {
				sign: 'gone',
				text: m.opening_key_gone()
			},
			marks.some(({ asked }) => asked) && { sign: 'asked', text: m.photos_key() }
		].filter((row) => row !== false);
	});
	const cornerName = (name: string, corner: 0 | 1) =>
		corner === 0 ? m.fit_room_corner_start({ name }) : m.fit_room_corner_end({ name });
	const cornerOf = (of: Room, corner: 0 | 1): Point =>
		corner === 0 ? { x: of.x1, y: of.y1 } : { x: of.x2, y: of.y2 };
	const chosenRoom = $derived(correcting && room !== null ? (rooms[room] ?? null) : null);

	const ends = $derived([m.fit_line_start(), m.fit_line_end()]);

	/** Which end of the line the arrows move. */
	let end = $state<0 | 1>(0);
	/** The corner that was chosen, and of which room; the whole room otherwise. */
	let grip = $state<{ of: number | string; corner: 0 | 1 } | null>(null);
	const chosenCorner = $derived(grip && grip.of === (things ? thing : room) ? grip.corner : null);
	const chosenPiece = $derived(pieces.find(({ piece }) => piece.id === selected) ?? null);

	function pickThing(id: string | null) {
		thing = id;
		grip = null;
	}
	function pickRoom(index: number | null) {
		room = index;
		grip = null;
	}

	type Way = (values: { cm: number }) => string;
	type Held = {
		key: string;
		/** Said above the arrows; a piece is named with its size instead. */
		caption: string | null;
		/** A piece's own size. */
		size?: string;
		name: string;
		at: Point;
		/** `done` once it is let go of. */
		put: (to: Point, done?: boolean) => void;
		/** What a screen reader hears after a move. */
		now: () => string;
		/** What the next tap does, when it is not said by its name. */
		aimed?: string;
		/** In place of a small step in any direction. */
		step?: (way: Step, cm: number, done: boolean) => void;
		can?: (way: Step) => boolean;
	};
	const whereIs = ({ x, y }: Point) => {
		if (!drawingCm || !ratio)
			return m.fit_now_share({ x: Math.round(x * 100), y: Math.round(y * 100) });
		const [wide, high] = [drawingCm, drawingCm / ratio];
		// Outside the landlord's picture it is from its edge that one counts.
		const across =
			x < 0
				? m.fit_now_left({ m: metres(-x * wide) })
				: x > 1
					? m.fit_now_right({ m: metres((x - 1) * wide) })
					: m.fit_now_across({ m: metres(x * wide) });
		const down =
			y < 0
				? m.fit_now_above({ m: metres(-y * high) })
				: y > 1
					? m.fit_now_below({ m: metres((y - 1) * high) })
					: m.fit_now_down({ m: metres(y * high) });
		return `${across}, ${down}.`;
	};

	/** The chosen piece and the room it stands in. */
	const standing = $derived.by(() => {
		if (!chosenPiece || !drawingCm || !ratio) return null;
		const { piece, place } = chosenPiece;
		const area = roomAt(place, rooms);
		if (!area) return null;
		return {
			area,
			gaps: gapsTo(area, piece, place, drawingCm, ratio),
			half: reach(piece, place.turn, drawingCm, ratio)
		};
	});
	const gapText = $derived.by(() => {
		if (!chosenPiece || rooms.length === 0) return '';
		if (!standing) return m.fit_gaps_none();
		const { left, right, up, down } = standing.gaps;
		const one = (gap: number, to: Way, over: Way) =>
			gap < 0 ? over({ cm: -gap }) : to({ cm: gap });
		const room = standing.area.name;
		const sides = [
			one(left, m.fit_gap_left, m.fit_gap_over_left),
			one(right, m.fit_gap_right, m.fit_gap_over_right)
		];
		if (!model) {
			sides.push(
				one(up, m.fit_gap_up, m.fit_gap_over_up),
				one(down, m.fit_gap_down, m.fit_gap_over_down)
			);
			return `${m.fit_gaps({ room })} ${sides.join(', ')}.`;
		}
		// The home in 3D is turned, and up is towards its roof: the sides are said to be the drawing's.
		sides.push(
			one(up, m.fit_gap_top, m.fit_gap_over_top),
			one(down, m.fit_gap_bottom, m.fit_gap_over_bottom)
		);
		return `${m.fit_gaps_drawing({ room })} ${sides.join(', ')}.`;
	});

	/** What is chosen, and how it is put somewhere else. */
	const held = $derived.by((): Held | null => {
		if (measuring) {
			const [i, at] = [end, line[end]];
			return {
				key: `end-${i}`,
				caption: ends[i],
				name: ends[i],
				at,
				put: (to) => (line[i] = to),
				now: () => `${ends[i]}. ${whereIs(line[i])}`
			};
		}
		if (correcting) {
			if (!chosenRoom || room === null) return null;
			const [i, area, corner] = [room, chosenRoom, chosenCorner];
			const [w, h] = [area.x2 - area.x1, area.y2 - area.y1];
			const at =
				corner === null ? { x: area.x1 + w / 2, y: area.y1 + h / 2 } : cornerOf(area, corner);
			const name = corner === null ? area.name : cornerName(area.name, corner);
			return {
				key: `room-${i}-${corner}`,
				caption: name,
				name,
				at,
				put: (to) =>
					onroom?.(
						i,
						corner === null
							? movedRoom(area, { x: to.x - w / 2, y: to.y - h / 2 })
							: resizedRoom(area, corner, to)
					),
				now: () => `${m.fit_room_label({ name, size: sizeOf(area) })}. ${whereIs(at)}`
			};
		}
		const opening = things?.find(({ id }) => id === thing);
		if (opening && chosenCorner !== null && isArea(opening)) {
			const [{ id, label, box }, corner] = [opening, chosenCorner];
			const area = { ...box, name: label };
			const name = cornerName(label, corner);
			return {
				key: `${id}-${corner}`,
				caption: name,
				name,
				at: cornerOf(area, corner),
				put: (to, done = true) => onstretch?.(id, corner, to, done),
				now: () => `${m.fit_room_label({ name, size: sizeOf(area) })}. ${whereIs(held!.at)}`
			};
		}
		if (opening?.kind === 'room') {
			const { id, label, box, at } = opening;
			return {
				key: id,
				caption: label,
				name: label,
				at,
				put: (to, done = true) => onthing?.(id, to, done),
				now: () =>
					`${m.fit_room_label({ name: label, size: sizeOf({ ...box, name: label }) })}. ${whereIs(at)}`
			};
		}
		if (opening) {
			const { id, label, moves, aimed, at } = opening;
			return {
				key: id,
				caption: moves,
				name: label,
				aimed,
				at,
				put: (to, done = true) => onthing?.(id, to, done),
				step: (way, cm, done) => onstep?.(id, way, cm, done),
				can: (way) => canstep?.(id, way, ARROW_CM) ?? true,
				now: () => `${label}. ${whereIs(at)}`
			};
		}
		if (!chosenPiece) return null;
		const { piece, place } = chosenPiece;
		return {
			key: piece.id,
			caption: null,
			size: `${piece.width_cm} × ${piece.depth_cm} cm`,
			name: piece.name,
			at: place,
			put: (to, done = true) => onmove(piece.id, { ...to, turn: place.turn }, done),
			now: () => {
				return [
					m.fit_now_turned({ name: piece.name, turn: place.turn }),
					whereIs(place),
					gapText
				].join(' ');
			}
		};
	});

	/** For screen readers, once the arrows have been let go of. */
	let said = $state('');
	let saying: ReturnType<typeof setTimeout> | undefined;
	export function tell() {
		clearTimeout(saying);
		saying = setTimeout(() => (said = held?.now() ?? ''), 500);
	}
	onDestroy(() => {
		clearTimeout(saying);
		letGo();
	});

	/** An arrow under the drawing moves this far; before the scale is known, a share of it. */
	const ARROW_CM = 5;
	const ARROW_SHARE = 0.005;
	const WAYS = $derived([
		{ way: ARROWS.ArrowLeft, label: m.fit_left(), turn: 180 },
		{ way: ARROWS.ArrowUp, label: m.fit_up(), turn: 270 },
		{ way: ARROWS.ArrowDown, label: m.fit_down(), turn: 90 },
		{ way: ARROWS.ArrowRight, label: m.fit_right(), turn: 0 }
	]);
	function nudge([x, y]: [number, number], done = true) {
		if (!held || !ratio) return;
		if (held.step) {
			held.step([x, y], ARROW_CM, done);
			return tell();
		}
		const by = drawingCm ? ARROW_CM / drawingCm : ARROW_SHARE;
		held.put(onSheet({ x: held.at.x + x * by, y: held.at.y + y * by * ratio }), done);
		tell();
	}

	/** Held down, an arrow keeps moving; the click that ends it is not one more step. */
	const HOLD_MS = 400;
	const REPEAT_MS = 70;
	let holding: ReturnType<typeof setInterval> | undefined;
	let repeated = false;
	function hold(way: [number, number]) {
		letGo();
		repeated = false;
		holding = setTimeout(() => {
			repeated = true;
			holding = setInterval(() => nudge(way, false), REPEAT_MS);
		}, HOLD_MS);
	}
	function letGo() {
		clearTimeout(holding);
		clearInterval(holding);
		if (holding && repeated) held?.put(held.at, true);
		holding = undefined;
	}

	/** Lets go of what is chosen, with a tap on the floor beside it or with Escape. */
	function release() {
		selected = null;
		if (correcting) pickRoom(null);
		pickThing(null);
	}
	const releases = (node: HTMLElement) => {
		const onclick = (event: MouseEvent) => {
			if (!(event.target as Element).closest('button')) release();
		};
		const onkeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') release();
		};
		node.addEventListener('click', onclick);
		node.addEventListener('keydown', onkeydown);
		return () => {
			node.removeEventListener('click', onclick);
			node.removeEventListener('keydown', onkeydown);
		};
	};

	/** Puts the keyboard's place on a piece. */
	/** The arrows have just been asked for: to them, and the drawing in view with them. */
	export async function showMoves() {
		await tick();
		if (!moveBox || !view) return;
		moveBox.querySelector('button')?.focus({ preventScroll: true });
		const { top } = view.getBoundingClientRect();
		// What ends it stands under them.
		const last = moveBox.nextElementSibling ?? moveBox;
		if (top < 0 || last.getBoundingClientRect().bottom > innerHeight - 80) {
			view.scrollIntoView({ block: 'start' });
		}
	}
	export function focusPiece(id: string) {
		frame?.querySelector<HTMLElement>(`[data-piece="${CSS.escape(id)}"]`)?.focus({
			preventScroll: true
		});
	}

	/** How wide a name is on its piece, to tell whether it fits there. */
	const pen = browser ? document.createElement('canvas').getContext('2d') : null;
	function nameWidth(name: string, isOnPiece = true): number {
		const size = 12 * text;
		if (pen && board) {
			const style = getComputedStyle(board);
			pen.font = isOnPiece
				? `700 ${size}px ${style.getPropertyValue('--font-label')}`
				: `400 ${size}px ${style.fontFamily}`;
		}
		// Its spacing, padding and the piece's border.
		return (pen?.measureText(name).width ?? name.length * 6) + name.length * 0.02 * size + 10;
	}

	const LINE_PX = $derived(16 * text);
	/** The pieces as they are drawn: their names on them where they fit, and beside them otherwise. */
	const shapes = $derived.by(() => {
		if (!drawingCm || !ratio || !boardPx) return [];
		const [cm, shape] = [drawingCm, ratio];
		return pieces.map(({ piece, place }) => {
			const [w, d] = [piece.width_cm * px, piece.depth_cm * px];
			const arm = armAt(piece, place, roomAt(place, rooms), cm, shape);
			const bent = isCornerSofa(piece) ? { arm, path: cornerPath(piece, arm) } : null;
			// The name of a corner sofa stands on its long part.
			const deep = bent ? cornerParts(piece, arm).long.d * px : d;
			const upright = place.turn % 180 > 45 && place.turn % 180 < 135;
			const [across, high] = upright ? [deep, w] : [w, deep];
			const rows = twoRows(piece.name);
			const fits =
				across >= nameWidth(piece.name) && high >= LINE_PX
					? [piece.name]
					: rows && high >= 2 * LINE_PX && across >= Math.max(...rows.map((row) => nameWidth(row)))
						? rows
						: null;
			const half = reach(piece, place.turn, cm, shape);
			const box = {
				x1: (place.x - half.x) * boardPx,
				x2: (place.x + half.x) * boardPx,
				y1: ((place.y - half.y) * boardPx) / shape,
				y2: ((place.y + half.y) * boardPx) / shape
			};
			return { piece, place, w, d, arm, bent, deep, rows: fits, box };
		});
	});
	/** Names that stand beside their pieces, and the rooms' sizes, clear of everything drawn. */
	const labels = $derived.by(() => {
		if (!ratio) return {};
		const taken = shapes
			.filter(({ piece }) => shapeOf(piece.name)[0] !== 'rug')
			.map(({ box }) => box);
		const names = shapes
			.filter(({ rows }) => !rows)
			.map(({ piece, box }) => {
				const [w, h] = [nameWidth(piece.name, false), LINE_PX];
				return { key: piece.id, w, h, spots: around(box, w, h), must: piece.id === selected };
			});
		const high = boardPx / ratio;
		const sizes = (showRooms && !near ? rooms : []).map((area, i) => {
			const [w, h] = [nameWidth(sizeLabel(area, i), isMeasured(i)), LINE_PX];
			const box = {
				x1: area.x1 * boardPx,
				x2: area.x2 * boardPx,
				y1: area.y1 * high,
				y2: area.y2 * high
			};
			return {
				key: `room-${i}`,
				w,
				h,
				spots: inside(box, w, h, nameWidth(area.name, false)),
				must: isMeasured(i)
			};
		});
		// Of a room that fills the picture, what is far outside it is not seen.
		const out = 24;
		const frame = {
			x1: near ? near.x1 * boardPx - out : -paper.left * boardPx,
			x2: near ? near.x2 * boardPx + out : (1 + paper.right) * boardPx,
			y1: near ? near.y1 * high - out : -paper.top * high,
			y2: near ? near.y2 * high + out : (1 + paper.bottom) * high
		};
		return placeLabels([...names, ...sizes], taken, frame);
	});
	/** Pieces and their fingers' reach lie over each other: the one that is really there, if any. */
	function under(event: MouseEvent, id: string): string {
		// A press from the keyboard has no place, only its button.
		if (!board || !drawingCm || !ratio || (event.type === 'click' && event.detail === 0)) return id;
		const box = board.getBoundingClientRect();
		const cm = drawingCm / box.width;
		const at = { x: (event.clientX - box.left) * cm, y: (event.clientY - box.top) * cm };
		return pieceUnder(at, shapes, drawingCm, ratio) ?? id;
	}

	/** Where a finger can take a corner: outside the room, but never off the drawing. */
	function cornerReach(at: Point, corner: 0 | 1): string {
		const [out, inside] = [24, 6];
		const high = ratio ? boardPx / ratio : 0;
		const side = (pos: number, size: number, more: [number, number]): [number, number] => {
			const free = (corner === 0 ? pos + more[0] : 1 + more[1] - pos) * size;
			const [away, back] = free < out + 8 ? [inside, out] : [out, inside];
			return corner === 0 ? [away, back] : [back, away];
		};
		const [left, right] = side(at.x, boardPx, [paper.left, paper.right]);
		const [top, bottom] = side(at.y, high, [paper.top, paper.bottom]);
		return `${-top}px ${-right}px ${-bottom}px ${-left}px`;
	}

	/** What the next tap on the drawing moves; choosing something else, or moving it, ends it. */
	let aim = $state<string | null>(null);
	/** A piece is moved by a drag, and by the rest only when that is asked for. */
	const moves = $derived(more || measuring || correcting || things !== null);
	const aimAt = $derived(held && `${held.key} ${held.at.x} ${held.at.y}`);
	const aiming = $derived(moves && held !== null && aim === aimAt);
	$effect(() => {
		if (aim !== aimAt) aim = null;
	});
	/** The next tap says where what is chosen goes; the keyboard's place goes to the arrows. */
	export async function startAim() {
		await tick();
		aim = aimAt;
		aimButton?.focus({ preventScroll: true });
		if (view && view.getBoundingClientRect().top < 0) view.scrollIntoView({ block: 'start' });
	}
	let moveBox = $state<HTMLElement>();
	let aimButton = $state<HTMLButtonElement>();
	function putAt(event: MouseEvent) {
		if (!held || !board) return;
		const box = board.getBoundingClientRect();
		held.put(
			onSheet({
				x: (event.clientX - box.left) / box.width,
				y: (event.clientY - box.top) / box.height
			})
		);
		aim = null;
		tell();
		aimButton?.focus({ preventScroll: true });
	}
</script>

{#snippet cross()}
	<svg viewBox="0 0 10 10" preserveAspectRatio="none">
		{#each ['halo', 'ink'] as layer (layer)}
			<path class={layer} d="M0 0L10 10M10 0L0 10" />
		{/each}
	</svg>
{/snippet}

{#snippet corners(
	of: number | string,
	area: Room,
	stretch: (corner: 0 | 1, to: Point, done: boolean) => void
)}
	{#each [0, 1] as const as corner (corner)}
		{@const at = cornerOf(area, corner)}
		<button
			type="button"
			class="corner"
			class:selected={chosenCorner === corner}
			style:left="{at.x * 100}%"
			style:top="{at.y * 100}%"
			style:--reach={cornerReach(at, corner)}
			aria-label={cornerName(area.name, corner)}
			aria-pressed={chosenCorner === corner}
			aria-describedby="fit-keys"
			onclick={() => (grip = { of, corner })}
			onpointerdown={(event) => {
				grip = { of, corner };
				drag(
					() => cornerOf(area, corner),
					(to, done) => stretch(corner, to, done)
				)(event);
			}}
			onkeydown={(event) => {
				const to = step(event, at, 0.002);
				if (!to) return;
				grip = { of, corner };
				stretch(corner, to, true);
				tell();
			}}
		></button>
	{/each}
{/snippet}

{#snippet mover()}
	{#if ratio && held && !settled && !model && !way && moves}
		<div class="move" bind:this={moveBox} role="group" aria-label={m.fit_move({ name: held.name })}>
			<!-- A piece has its name in the card around them. -->
			{#if held.caption}
				<p>{held.step ? held.caption : m.fit_move({ name: held.caption })}</p>
			{/if}
			<div class="ways">
				{#each WAYS as { way, label, turn } (turn)}
					<button
						type="button"
						class="secondary way"
						aria-label={label}
						aria-disabled={held.can && !held.can(way) ? true : undefined}
						onpointerdown={(event) => {
							if (event.button === 0) hold(way);
						}}
						onpointerup={letGo}
						onpointerleave={letGo}
						onpointercancel={letGo}
						oncontextmenu={(event) => event.preventDefault()}
						onclick={(event) => {
							// A press on a key has no hold before it.
							if (!repeated || event.detail === 0) nudge(way);
							repeated = false;
						}}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true" style:transform="rotate({turn}deg)">
							<path d="M4 12h15M13 6l6 6-6 6" />
						</svg>
					</button>
				{/each}
				<button
					type="button"
					class="secondary"
					aria-pressed={aiming}
					bind:this={aimButton}
					onclick={() => (aim = aiming ? null : aimAt)}
				>
					{m.fit_aim()}
				</button>
			</div>
			<p class="hint" class:visually-hidden={things} role="status">
				{aiming ? (held.aimed ?? m.fit_aim_how({ name: held.name })) : ''}
			</p>
		</div>
	{/if}
{/snippet}

<div class="board-frame" class:slim class:stays={stays && !slim}>
	<div
		class="drawing"
		tabindex="-1"
		bind:this={frame}
		bind:offsetHeight={drawingHigh}
		style:--drawing-high="{drawingHigh}px"
	>
		{@render head()}
		{#if failed}
			<div class="missing">
				<p role="status">{m.floor_plan_failed()}</p>
				<button type="button" class="secondary" bind:this={retryButton} onclick={retry}>
					{m.error_retry()}
				</button>
			</div>
		{:else if model}
			<div class="solid" style:--ratio={ratio ?? 1}>{@render model()}</div>
			<!-- As high as the button under the drawing, so that nothing jumps between the two. -->
			{#if slim && near}<span class="spacer" aria-hidden="true"></span>{/if}
		{:else}
			<div class="view" class:measuring={ratio && measuring} bind:this={view}>
				<div
					class="sheet"
					class:enlarged
					style:--ratio={ratio ?? 1}
					style:--zoom={zoom}
					style:--across={sheet.across}
					style:--down={sheet.down}
					style:--left={paper.left}
					style:--top={paper.top}
					style:--right={paper.right}
					style:--bottom={paper.bottom}
					{@attach releases}
				>
					<div
						class="board"
						class:measuring
						class:new-rooms={ending && fresh.rooms}
						class:new-line={ending && fresh.line && settled}
						style:--last="{LAST_MS}ms"
						style:--mark={markSize}
						bind:this={board}
						bind:clientWidth={boardPx}
					>
						{#if !loaded}<p class="loading" class:over={ratio !== null} role="status">
								{m.floor_plan_loading()}
							</p>{/if}
						{#key attempt}
							<img
								class:mirrored
								{src}
								{alt}
								draggable="false"
								referrerpolicy="no-referrer"
								{@attach shape}
								onerror={missing}
							/>
						{/key}
						{#if (reading || ending) && ratio && loaded}
							{#key ending}
								<span class="lamp" class:paused={dragging} class:last={ending} aria-hidden="true"
								></span>
							{/key}
						{/if}
						{#if ratio && cleared && !measuring && !correcting}
							<ClearedPlan {...cleared} {rooms} {mirrored} />
						{/if}
						{#if ratio && measuring}
							<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
								<line
									x1={line[0].x * 100}
									y1={line[0].y * 100}
									x2={line[1].x * 100}
									y2={line[1].y * 100}
								/>
							</svg>
							{#each line as at, i (i)}
								<button
									type="button"
									class="end"
									class:selected={end === i}
									style:left="{at.x * 100}%"
									style:top="{at.y * 100}%"
									aria-label={ends[i]}
									aria-pressed={end === i}
									aria-describedby="fit-keys"
									onclick={() => (end = i as 0 | 1)}
									onpointerdown={(event) => {
										end = i as 0 | 1;
										drag(
											() => line[i],
											(to) => (line[i] = to)
										)(event);
									}}
									onkeydown={(event) => {
										const to = step(event, at, 0.002);
										if (!to) return;
										end = i as 0 | 1;
										line[i] = to;
										tell();
									}}
								></button>
							{/each}
						{:else if ratio && correcting}
							{#each rooms as area, i (i)}
								<button
									type="button"
									class="room"
									class:selected={room === i}
									style:left="{area.x1 * 100}%"
									style:top="{area.y1 * 100}%"
									style:width="{(area.x2 - area.x1) * 100}%"
									style:height="{(area.y2 - area.y1) * 100}%"
									aria-label={m.fit_room_label({ name: area.name, size: sizeOf(area) })}
									aria-pressed={room === i}
									aria-describedby="fit-keys"
									onclick={() => pickRoom(i)}
									onpointerdown={(event) => {
										// A finger scrolls over the rooms until it has chosen one.
										if (event.pointerType !== 'mouse' && room !== i) return;
										pickRoom(i);
										drag(
											() => cornerOf(area, 0),
											(to) => onroom?.(i, movedRoom(area, to))
										)(event);
									}}
									onkeydown={(event) => {
										const to = step(event, cornerOf(area, 0), 0.002);
										if (!to) return;
										pickRoom(i);
										onroom?.(i, movedRoom(area, to));
										tell();
									}}
								>
									<!-- Only the chosen one: the others' names would cover the drawing's own. -->
									{#if room === i && (area.x2 - area.x1) * boardPx >= 34 * text}
										<span class="name">{area.name}<br />{sizeOf(area)}</span>
									{/if}
								</button>
							{/each}
							{#if chosenRoom && room !== null}
								{@const [area, i] = [chosenRoom, room]}
								{@render corners(i, area, (corner, to) =>
									onroom?.(i, resizedRoom(area, corner, to))
								)}
							{/if}
						{:else if ratio && drawingCm}
							{#each showRooms ? rooms : [] as area, i (i)}
								<!-- The page lists the same rooms and sizes as text. -->
								<div
									class="room still"
									class:measured={measured[i] && measuredText(measured[i]) !== ''}
									aria-hidden="true"
									style:--at={area.y1}
									style:left="{area.x1 * 100}%"
									style:top="{area.y1 * 100}%"
									style:width="{(area.x2 - area.x1) * 100}%"
									style:height="{(area.y2 - area.y1) * 100}%"
								></div>
								{@const at = labels[`room-${i}`]}
								{#if at && !way}
									<span
										class="size"
										class:done={isMeasured(i)}
										style:--at={area.y1}
										style:left="{at.x}px"
										style:top="{at.y}px"
										aria-hidden="true"
									>
										{sizeLabel(area, i)}
									</span>
								{/if}
							{/each}
							{#if standing && chosenPiece && !way}
								{@const { area, half, gaps } = standing}
								{@const { x, y } = chosenPiece.place}
								<svg
									class="gaps"
									viewBox="0 0 100 100"
									preserveAspectRatio="none"
									aria-hidden="true"
								>
									{#each [[gaps.left, area.x1, y, x - half.x, y], [gaps.right, x + half.x, y, area.x2, y], [gaps.up, x, area.y1, x, y - half.y], [gaps.down, x, y + half.y, x, area.y2]] as [gap, x1, y1, x2, y2], i (i)}
										{#if gap > 0}
											<line x1={x1 * 100} y1={y1 * 100} x2={x2 * 100} y2={y2 * 100} />
										{/if}
									{/each}
								</svg>
							{/if}
							{#each shapes as { piece, place, w, d, bent, deep, rows } (piece.id)}
								<button
									type="button"
									class="piece"
									class:selected={selected === piece.id}
									class:backed={hasBack(piece.name)}
									class:bent
									class:wanted={piece.choice === 'buy'}
									data-piece={piece.id}
									style:left="{place.x * 100}%"
									style:top="{place.y * 100}%"
									style:width="{w}px"
									style:height="{d}px"
									style:--turn="{place.turn}deg"
									style:--reach-x="{Math.min(0, (w - TOUCH_PX) / 2)}px"
									style:--reach-y="{Math.min(0, (d - TOUCH_PX) / 2)}px"
									aria-label="{m.fit_piece_label({
										name: piece.name,
										width: piece.width_cm,
										depth: piece.depth_cm
									})}{piece.choice === 'buy' ? `, ${m.furniture_wanted()}` : ''}"
									aria-pressed={selected === piece.id}
									aria-describedby="fit-keys"
									onclick={(event) => {
										const id = under(event, piece.id);
										selected = id;
										if (id !== piece.id) focusPiece(id);
									}}
									onpointerdown={(event) => {
										const isMouse = event.pointerType === 'mouse';
										// A finger on a piece that is not chosen scrolls the page; a tap chooses it.
										if (!isMouse && selected !== piece.id) return;
										const id = isMouse ? under(event, piece.id) : piece.id;
										const from = pieces.find((one) => one.piece.id === id)?.place ?? place;
										selected = id;
										drag(
											() => from,
											(to, done) => onmove(id, { ...to, turn: from.turn }, done)
										)(event);
									}}
									onkeydown={(event) => pieceKey(event, piece.id, place)}
								>
									{#if bent}
										<svg viewBox="0 0 {piece.width_cm} {piece.depth_cm}" aria-hidden="true">
											<path d={bent.path} />
											<!-- Its two backs. -->
											<path
												class="rear"
												d="M0 0H{piece.width_cm}M{bent.arm < 0
													? 0
													: piece.width_cm} 0V{piece.depth_cm}"
											/>
										</svg>
									{/if}
									{#if rows}
										<span style:top={bent ? `${(deep - d) / 2}px` : null}>
											{#each rows as row, i (i)}{#if i > 0}<br />{/if}{row}{/each}
										</span>
									{/if}
								</button>
								{@const at = labels[piece.id]}
								{#if at}
									<!-- Too small to hold its name, which stands beside it. -->
									<span
										class="beside"
										style:left="{at.x}px"
										style:top="{at.y}px"
										aria-hidden="true"
									>
										{piece.name}
									</span>
								{/if}
							{/each}
						{/if}
						{#if ratio && !measuring && !correcting}
							<!-- The landlord's picture stays as it was: what is not true on it is crossed out. -->
							{#each marks as { kind, box, gone, asked }, i (i)}
								{@const least = gone ? CROSS_PX : THICK_PX}
								<span
									class="mark {kind}"
									class:gone
									class:asked
									aria-hidden="true"
									style:left="{((box.x1 + box.x2) / 2) * 100}%"
									style:top="{((box.y1 + box.y2) / 2) * 100}%"
									style:width="{gone && kind !== 'balcony'
										? CROSS_PX
										: Math.max(least, Math.abs(box.x2 - box.x1) * boardPx)}px"
									style:height="{gone && kind !== 'balcony'
										? CROSS_PX
										: Math.max(least, (Math.abs(box.y2 - box.y1) * boardPx) / ratio)}px"
								>
									{#if gone}{@render cross()}{/if}
								</span>
							{/each}
						{/if}
						{#if ratio && drawingCm && things}
							{#each marked as { one, w, h, across, down } (one.id)}
								{@const { id, kind, label, at, box, left, n } = one}
								{@const size = isArea(one) ? sizeOf({ ...box, name: label }) : ''}
								<button
									type="button"
									class="thing {kind}"
									class:selected={thing === id}
									class:left
									data-thing={id}
									style:left="{((box.x1 + box.x2) / 2) * 100}%"
									style:top="{((box.y1 + box.y2) / 2) * 100}%"
									style:width="{w}px"
									style:height="{h}px"
									style:--reach-x="{across}px"
									style:--reach-y="{down}px"
									aria-label={size ? m.fit_room_label({ name: label, size }) : label}
									aria-pressed={thing === id}
									aria-describedby="fit-keys"
									onclick={() => pickThing(id)}
									onpointerdown={(event) => {
										// A finger scrolls over them until it has chosen one.
										if (event.pointerType !== 'mouse' && thing !== id) return;
										pickThing(id);
										drag(
											() => at,
											(to, done) => onthing?.(id, to, done)
										)(event);
									}}
									onkeydown={(event) => {
										const way = ARROWS[event.key];
										if (!way) return;
										const to = kind === 'room' && step(event, at, 0.002);
										event.preventDefault();
										pickThing(id);
										if (to) onthing?.(id, to, true);
										else onstep?.(id, way, ARROW_CM * (event.shiftKey ? 5 : 1), true);
										tell();
									}}
								>
									{#if n}<span class="n">{n}</span>{/if}
									<!-- A room's own name is on the drawing, where it can be read. -->
									{#if thing === id && size && w >= 34 * text}
										<span class="name">{label}<br />{size}</span>
									{:else if (kind === 'balcony' || (mirrored && size)) && w >= nameWidth(label)}
										<span class="name">{label}</span>
									{/if}
								</button>
							{/each}
							{#each marked.filter(({ one }) => one.id === thing && isArea(one)) as { one } (one.id)}
								{@render corners(one.id, { ...one.box, name: one.label }, (corner, to, done) =>
									onstretch?.(one.id, corner, to, done)
								)}
							{/each}
						{/if}
						{#if ratio && way && !measuring && !correcting}
							<!-- The page says the same in words. -->
							<svg class="way" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
								{#each ['under', 'over'] as layer (layer)}
									<polyline
										class={layer}
										points={way.points.map(({ x, y }) => `${x * 100},${y * 100}`).join(' ')}
									/>
								{/each}
							</svg>
							{#each way.doors as at, i (i)}
								<span
									class="stop"
									class:marked={wayMarks.some(({ door, stops }) => stops && door === i)}
									style:left="{at.x * 100}%"
									style:top="{at.y * 100}%"
									aria-hidden="true"
								>
									{i + 1}
								</span>
							{/each}
							{#each wayMarks as { at, text, door, stops, above }, i (i)}
								{#if door === null}
									<span
										class="stop bare"
										class:marked={stops}
										style:left="{at.x * 100}%"
										style:top="{at.y * 100}%"
										aria-hidden="true"
									></span>
								{/if}
								<span
									class="beside narrow"
									class:marked={stops}
									class:above
									class:from-left={at.x < 0.25}
									class:from-right={at.x > 0.75}
									style:left="{at.x * 100}%"
									style:top="{at.y * 100}%"
									aria-hidden="true"
								>
									{text}
								</span>
							{/each}
						{/if}
						{#if aiming}
							<!-- Only for a tap: with a keyboard the arrows do the same. -->
							<button type="button" class="target" tabindex="-1" aria-hidden="true" onclick={putAt}
							></button>
						{/if}
					</div>
				</div>
			</div>
			{#if things && aiming && held}
				<!-- Right under the drawing, where the tap is to go: the tools may be below the screen. -->
				<p class="key aimed" aria-hidden="true">
					{held.aimed ?? m.fit_aim_how({ name: held.name })}
				</p>
			{:else if ratio && drawingCm && !measuring && !correcting && !way && key.length > 0}
				<ul class="key">
					{#each key as { sign, text } (sign)}
						<li>
							<span class="sign {sign}" aria-hidden="true">
								{#if sign === 'gone'}{@render cross()}{/if}
							</span>
							{text}
						</li>
					{/each}
				</ul>
			{/if}
			{#if things}<p class="note" role="status">{note}</p>{/if}
			{#if ratio}
				<div class="under">
					<button type="button" class="link tap" aria-pressed={enlarged} onclick={enlarge}>
						{enlarged ? m.fit_smaller() : m.fit_larger()}
					</button>
					{@render question?.()}
				</div>
			{/if}
		{/if}
	</div>
	<div class="tools">
		{@render answer?.()}
		<!-- A piece's arrows are in its own card. -->
		{@render turns?.(ratio && !settled && !way ? gapText : '', mover)}
		{#if measuring || correcting || things}{@render mover()}{/if}
		<!-- In 3D they stand with the keys to walk with. -->
		{#if ratio && !settled && !model && (measuring || correcting || things || pieces.length > 0)}
			<!-- Seen where there is a mouse, and so most likely a keyboard. -->
			<p class="keys muted" class:visually-hidden={way !== null} id="fit-keys">
				{measuring || correcting || things ? m.fit_line_keys() : m.fit_piece_keys()}
			</p>
		{/if}
		{@render tools()}
	</div>
	<p class="visually-hidden" role="status">{said}</p>
</div>

<style>
	/* The drawing is never so high that what moves things on it is out of sight. */
	.board-frame {
		--high: max(13rem, 48svh);
		display: grid;
		gap: 0.75rem;
	}

	.drawing,
	.tools {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		align-content: start;
		min-width: 0;
	}

	.drawing:focus {
		outline: none;
	}

	.board-frame :global(:is(p, h2, h3)) {
		margin: 0;
	}

	/* A low screen: the main button is on it too. */
	@media (max-width: 63.99rem) and (max-height: 43rem) {
		.board-frame {
			--high: max(13rem, 38svh);
		}

		/* The line only waits for a yes, and what says so is to be seen under it. */
		.board-frame:has(.view.measuring) {
			--high: max(9.5rem, 30svh);
		}
	}

	@media (min-width: 64rem) {
		.board-frame {
			/* Under the header, the title and the heading, all of it is still on the screen. */
			--high: max(13rem, min(60svh, 100svh - 26.5rem));
			grid-template-columns: minmax(0, 1fr) 23rem;
			gap: 1.5rem;
			align-items: start;
		}

		/* Stays while the furniture beside it is scrolled. */
		.drawing {
			position: sticky;
			top: calc(var(--app-tabs-height) + 0.75rem);
		}
	}

	/* A phone on its side: what is changed beside the picture, or the picture is out of sight. */
	@media (min-width: 40rem) and (max-width: 63.99rem) and (max-height: 28rem) {
		.board-frame {
			--high: max(10rem, 100svh - 9.5rem);
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			gap: 1rem;
			align-items: start;
		}

		/* Its button at the bottom is never left under the tabs. */
		.drawing {
			position: sticky;
			top: min(
				calc(var(--app-tabs-height) + 0.5rem),
				calc(100svh - var(--dock) - var(--drawing-high, 0px))
			);
		}
	}

	/* What is under it goes by while the picture stands still. */
	@media (max-width: 63.99rem) {
		.slim {
			--high: min(34svh, 18rem);
		}

		.slim .drawing {
			display: contents;
		}

		.slim .solid {
			position: sticky;
			top: var(--app-tabs-height);
			z-index: 2;
			margin-block: -0.5rem;
			padding-block: 0.5rem;
			background: var(--color-surface);
		}

		/* The drawing too: its frame is its own ground. */
		.slim .view {
			position: sticky;
			top: calc(var(--app-tabs-height) + 0.5rem);
			z-index: 2;
			box-shadow: 0 0 0 0.5rem var(--color-surface);
		}

		.slim .solid :global(.picture) {
			height: var(--high);
			min-height: 0;
			aspect-ratio: auto;
		}

		:global(:root:has(.board-frame.slim)) {
			scroll-padding-top: calc(var(--app-tabs-height) + min(34svh, 18rem) + 1.5rem);
		}
	}

	/* The time of day is picked under the home that the light moves in. */
	@media (max-width: 63.99rem) and (min-height: 28.01rem) {
		.stays .drawing {
			display: contents;
		}

		.stays .solid {
			position: sticky;
			top: var(--app-tabs-height);
			z-index: 2;
			margin-block: -0.5rem;
			padding-block: 0.5rem;
			background: var(--color-surface);
		}

		:global(:root:has(.board-frame.stays)) {
			scroll-padding-top: calc(var(--app-tabs-height) + max(13rem, 48svh) + 1.5rem);
		}
	}

	@media (max-width: 63.99rem) and (min-height: 28.01rem) and (max-height: 43rem) {
		:global(:root:has(.board-frame.stays)) {
			scroll-padding-top: calc(var(--app-tabs-height) + max(13rem, 38svh) + 1.5rem);
		}
	}

	/* What one came for is always in reach, over what goes by under it. */
	.board-frame :global(.bar:not(dialog *)) {
		position: sticky;
		z-index: 1;
		/* Large text on a low screen leaves no room for it, and it then scrolls with the rest. */
		bottom: min(var(--dock), (100svh - 20rem) * 99);
		display: grid;
		justify-items: start;
		gap: 0.35rem;
		/* Wider than what goes by under it, frames and all. */
		margin-inline: -0.3rem;
		padding: 0.5rem 0.3rem;
		border-top: 1px solid var(--color-border);
		background: var(--color-surface);
		box-shadow: 0 0.6rem 0 var(--color-surface);
	}

	:global(:root:has(.board-frame .bar)) {
		scroll-padding-bottom: calc(var(--dock) + 5rem);
	}

	/* A low screen: what is asked about, the question and its answers at the same time. */
	@media (max-width: 63.99rem) and (min-height: 28.01rem) and (max-height: 46rem) {
		.slim:has(.mark.asked) {
			--high: max(9rem, 100svh - 32rem);
		}
	}

	/* A phone lying down has no height for both. */
	@media (max-width: 63.99rem) and (max-height: 28rem) and (min-width: 35rem) {
		.slim {
			/* The button under the drawing is in view too. */
			--high: calc(100svh - var(--app-tabs-height) - var(--dock) - 4.25rem);
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-rows: repeat(3, auto) 1fr;
			align-items: start;
		}

		.slim .drawing > :global(*) {
			grid-column: 1;
		}

		.slim .solid {
			margin-block: 0;
		}

		.slim .drawing > .under {
			position: sticky;
			top: calc(var(--app-tabs-height) + var(--high) + 1rem);
			margin: 0;
		}

		.slim .tools {
			grid-column: 2;
			grid-row: 1 / span 4;
		}

		:global(:root:has(.board-frame.slim)) {
			scroll-padding-top: calc(var(--app-tabs-height) + 0.75rem);
		}
	}

	.slim .keys {
		display: none;
	}

	.keys {
		display: none;
		font-size: 0.875rem;
	}

	@media (hover: hover) and (pointer: fine) {
		.keys {
			display: block;
		}
	}

	.loading {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--color-shell);
	}

	/* As much space as the drawing takes, so that nothing jumps when one replaces the other. */
	.solid :global(.picture) {
		isolation: isolate;
		position: relative;
		overflow: hidden;
		width: 100%;
		aspect-ratio: var(--ratio);
		min-height: min(18rem, var(--high), 90vw);
		max-height: var(--high);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	.view {
		overflow: auto;
		max-height: calc(var(--high) + 2px);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	/* The drawing and the empty paper around it fit in the view, whatever their shape. */
	.sheet {
		--fits: min(100%, var(--high) * var(--ratio) * var(--across) / var(--down));
		display: flow-root;
		width: var(--fits);
		margin-inline: auto;
		overflow: hidden;
	}

	/* Its margins are shares of the sheet's width, the ones above and below it too. */
	.board {
		--share: calc(100% / var(--across));
		position: relative;
		width: var(--share);
		margin: calc(var(--share) * var(--top) / var(--ratio)) 0
			calc(var(--share) * var(--bottom) / var(--ratio)) calc(var(--share) * var(--left));
	}

	/* Room for the rings at the ends of a line along the drawing's edge. */
	.view.measuring {
		max-height: calc(var(--high) + 2.8rem + 2px);
		padding-block: 1.4rem;
	}

	.sheet:has(.measuring) {
		overflow: visible;
	}

	@media (max-height: 43rem) {
		.view.measuring {
			max-height: calc(var(--high) + 1.4rem + 2px);
			padding-block: 0.7rem;
		}
	}

	.sheet.enlarged {
		width: calc(var(--fits) * var(--zoom));
	}

	img {
		display: block;
		width: 100%;
		aspect-ratio: var(--ratio);
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}

	img.mirrored {
		transform: scaleX(-1);
	}

	/* Its shape is not known yet, so it would show squeezed. */
	.loading:not(.over) ~ img {
		visibility: hidden;
	}

	/* Its shape is: the drawing covers the words as it comes, also before the page has woken up. */
	.loading.over ~ img {
		position: relative;
	}

	/* As a lamp held over the drawing: back and forth, as nobody knows how far AI has come. */
	.lamp {
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: linear-gradient(
			transparent,
			color-mix(in srgb, var(--color-light) 55%, transparent) 48%,
			color-mix(in srgb, var(--color-light) 75%, black) 49.4% 50.6%,
			color-mix(in srgb, var(--color-light) 55%, transparent) 52%,
			transparent
		);
		/* The drawing's own lines stay as dark as they are. */
		mix-blend-mode: multiply;
		background-size: 100% 40%;
		background-repeat: no-repeat;
		animation: over 2600ms ease-in-out infinite alternate;
	}

	/* From just above the drawing's edge to just under it. */
	@keyframes over {
		from {
			background-position-y: -25%;
		}
		to {
			background-position-y: 125%;
		}
	}

	.lamp.paused {
		animation-play-state: paused;
	}

	.lamp.last {
		animation: over var(--last) ease-in forwards;
	}

	.new-rooms :is(.room.still, .size),
	.new-line > :is(svg, .end) {
		animation: found 250ms ease-out calc(var(--at, 0.5) * var(--last)) backwards;
	}

	@keyframes found {
		from {
			opacity: 0;
		}
	}

	/* Nothing moves: the whole drawing is lit, and dims and brightens. */
	@media (prefers-reduced-motion: reduce) {
		.lamp {
			background: color-mix(in srgb, var(--color-light) 30%, transparent);
			animation: lit 2400ms ease-in-out infinite;
		}

		.lamp.last {
			display: none;
		}

		.new-rooms :is(.room.still, .size),
		.new-line > :is(svg, .end) {
			animation-delay: 0s;
		}
	}

	@keyframes lit {
		50% {
			opacity: 0.3;
		}
	}

	.board svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	line {
		stroke: var(--color-drawing-line);
		stroke-width: 2px;
		vector-effect: non-scaling-stroke;
	}

	.gaps line {
		stroke: var(--color-drawing-room);
		stroke-width: 1.5px;
	}

	.end,
	.thing,
	.piece {
		position: absolute;
		min-height: 0;
		padding: 0;
		cursor: grab;
	}

	/* Until a piece is chosen, a finger on it scrolls the page. */
	.end,
	.thing.selected,
	.piece.selected {
		touch-action: none;
	}

	.end:active,
	.thing:active,
	.piece:active {
		cursor: grabbing;
	}

	/* A ring, so that the finger's target leaves the exact spot in view. */
	.end {
		width: 2.75rem;
		height: 2.75rem;
		border: 2px solid var(--color-drawing-line);
		border-radius: 50%;
		background: radial-gradient(
			circle,
			var(--color-drawing-line) 0 2px,
			color-mix(in srgb, var(--color-drawing-line) 10%, transparent) 2.5px
		);
		transform: translate(-50%, -50%);
	}

	/* The end that the arrows move. */
	.end.selected {
		border-width: 4px;
	}

	.room {
		position: absolute;
		display: grid;
		place-items: center;
		min-height: 0;
		padding: 0;
		border: 2px solid var(--color-drawing-room);
		border-radius: 0;
		background: color-mix(in srgb, var(--color-drawing-room) 8%, transparent);
		color: var(--color-drawing-room-text);
		cursor: grab;
	}

	.room.still {
		border: 1px dashed var(--color-drawing-room);
		background: none;
		pointer-events: none;
	}

	.room.still.measured {
		border-style: solid;
	}

	.size.done {
		z-index: 1;
		font-weight: 700;
	}

	.room.selected {
		z-index: 1;
		background: color-mix(in srgb, var(--color-drawing-room) 22%, transparent);
		/* Until it is chosen, a finger on a room scrolls the page. */
		touch-action: none;
	}

	.room .name {
		place-self: start;
		text-align: left;
	}

	/* As on a drawing: a window is a filled bar in the wall, and a door an opening in it. */
	.thing {
		z-index: 2;
		border: 2px solid var(--color-drawing-room);
		border-radius: 0;
		background: var(--color-drawing);
		transform: translate(-50%, -50%);
	}

	.thing.window {
		background: var(--color-drawing-room);
	}

	.thing.balcony {
		z-index: 1;
		border-style: dashed;
		background: color-mix(in srgb, var(--color-drawing-room) 12%, transparent);
	}

	/* On no wall: drawn where it was read, as what is missing. */
	/* Its walls are on the drawing: only enough to show that it can be tapped. */
	.thing.room {
		z-index: 0;
		display: block;
		border-width: 1px;
		background: color-mix(in srgb, var(--color-drawing-room) 6%, transparent);
	}

	.thing.left {
		border-color: var(--color-drawing-line);
		border-style: dashed;
		background: color-mix(in srgb, var(--color-drawing-line) 25%, var(--color-drawing));
	}

	.thing .n {
		position: absolute;
		top: 50%;
		left: 50%;
		min-width: 1.15rem;
		padding: 0 0.2rem;
		border-radius: 1rem;
		background: var(--color-drawing-line);
		color: var(--color-drawing);
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1.15rem;
		text-align: center;
		transform: translate(-50%, -50%);
	}

	.thing .name {
		position: absolute;
		top: 2px;
		left: 2px;
		/* Whole in large text too, outside what it names. */
		width: max-content;
		max-width: none;
		overflow: visible;
		color: var(--color-drawing-room-text);
		text-align: left;
	}

	/* As the things above, but only to look at. */
	.mark {
		position: absolute;
		border: 2px solid var(--color-drawing-room);
		background: var(--color-drawing);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	.mark.window,
	.sign.window {
		background: var(--color-drawing-room);
	}

	.mark.balcony,
	.sign.balcony {
		border-style: dashed;
		background: color-mix(in srgb, var(--color-drawing-room) 12%, transparent);
	}

	/* What is asked about: in the line's colour, which nothing else has here, and round it. */
	.mark.asked,
	.sign.asked {
		outline: 2px solid var(--color-drawing-line);
		outline-offset: 4px;
	}

	.mark.asked {
		z-index: 3;
	}

	/* The ring by itself, on paper as the drawing is. */
	.sign.asked {
		border: 2px solid var(--color-drawing-line);
		outline: 2px solid var(--color-drawing);
		outline-offset: 0;
	}

	.mark.gone {
		border: 0;
		background: none;
	}

	/* What is drawn there is still seen, as what it was. */
	.mark.balcony.gone {
		background: color-mix(in srgb, var(--color-drawing) 65%, transparent);
	}

	.mark svg,
	.sign svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.mark path,
	.sign path {
		fill: none;
		stroke: var(--color-drawing);
		stroke-width: 5px;
		vector-effect: non-scaling-stroke;
	}

	:is(.mark, .sign) path.ink {
		stroke: var(--color-drawing-room);
		stroke-width: 2px;
	}

	.key {
		display: flex;
		flex-wrap: wrap;
		gap: 0.15rem 1rem;
		margin: 0;
		padding: 0;
		font-size: 0.875rem;
		list-style: none;
	}

	.note:empty {
		display: none;
	}

	.key.aimed {
		font-weight: 700;
	}

	.key li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	/* On a piece of the drawing's own paper, so that it looks the same in the dark. */
	.sign {
		position: relative;
		flex: none;
		width: 1.25rem;
		height: 0.5rem;
		border: 2px solid var(--color-drawing-room);
		background: var(--color-drawing);
		outline: 2px solid var(--color-drawing);
	}

	.sign.balcony {
		height: 0.75rem;
		background: color-mix(in srgb, var(--color-drawing-room) 12%, var(--color-drawing));
	}

	.sign.left {
		border: 2px dashed var(--color-drawing-line);
		background: color-mix(in srgb, var(--color-drawing-line) 25%, var(--color-drawing));
	}

	.sign.gone {
		width: 0.75rem;
		height: 0.75rem;
		border: 0;
	}

	.thing::before {
		content: '';
		position: absolute;
		inset: var(--reach-y) var(--reach-x);
	}

	.thing.selected {
		z-index: 3;
		outline: 3px solid var(--color-light);
		box-shadow: 0 0 0 5px var(--color-shell);
	}

	.thing:is(.room, .balcony).selected {
		z-index: 1;
		background: color-mix(in srgb, var(--color-light) 45%, transparent);
	}

	.size {
		position: absolute;
		color: var(--color-drawing-room-text);
	}

	.name,
	.size {
		overflow: hidden;
		max-width: 100%;
		padding: 1px 3px;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		font-size: 0.75rem;
		letter-spacing: 0;
		line-height: 1.15;
		text-overflow: ellipsis;
		text-transform: none;
		white-space: nowrap;
		pointer-events: none;
	}

	/* Outside the room, so that a small one still has a middle to drag. */
	/* Also over the next tap's target, so that it can be dragged at once. */
	.corner {
		position: absolute;
		z-index: 5;
		width: 1rem;
		height: 1rem;
		min-height: 0;
		padding: 0;
		border: 2px solid var(--color-drawing);
		border-radius: 50%;
		background: var(--color-drawing-room);
		outline: 1px solid var(--color-drawing-room);
		transform: translate(-50%, -50%);
		touch-action: none;
		cursor: nwse-resize;
	}

	/* The corner that the arrows move. */
	.corner.selected {
		width: 1.5rem;
		height: 1.5rem;
	}

	.corner::before {
		content: '';
		position: absolute;
		inset: var(--reach);
	}

	.piece {
		display: grid;
		place-items: center;
		border: 2px solid var(--color-shell);
		/* Square, as its corners are drawn to scale. */
		border-radius: 0;
		/* Thin enough to see a wall or a door that it stands on. */
		background: color-mix(in srgb, var(--color-shell) 40%, transparent);
		color: var(--color-shell-text);
		transform: translate(-50%, -50%) rotate(var(--turn));
	}

	/* Which side is the back, as in 3D. */
	.piece.backed {
		border-top-width: 6px;
	}

	/* A corner sofa is drawn as the L it is. */
	.piece.bent {
		border: 0;
		background: none;
	}

	/* Not owned yet: an outline to fill. */
	.piece.wanted:not(.bent) {
		border-style: dashed;
		background: color-mix(in srgb, var(--color-drawing) 55%, transparent);
	}

	.wanted path {
		fill: color-mix(in srgb, var(--color-drawing) 55%, transparent);
		stroke-dasharray: 8 5;
	}

	/* What is chosen is the L, not the floor in its bend. */
	.piece.bent.selected {
		background: none;
	}

	.piece.bent.selected:not(:focus-visible) {
		outline: none;
	}

	.piece.bent.selected::after {
		content: none;
	}

	/* Half of each line is outside the sofa, and cut off. */
	.bent svg {
		overflow: hidden;
	}

	.bent path {
		fill: color-mix(in srgb, var(--color-shell) 40%, transparent);
		stroke: var(--color-shell);
		stroke-width: 4px;
		vector-effect: non-scaling-stroke;
	}

	.bent .rear {
		fill: none;
		stroke-width: 12px;
	}

	.bent.selected path:not(.rear) {
		fill: color-mix(in srgb, var(--color-light) 70%, transparent);
	}

	.piece::before {
		content: '';
		position: absolute;
		inset: var(--reach-y) var(--reach-x);
	}

	.piece.selected {
		z-index: 1;
		outline: 3px solid var(--color-light);
		background: color-mix(in srgb, var(--color-light) 45%, transparent);
	}

	/* A dark line around the amber one, which is too light to show on white. */
	.piece.selected::after {
		content: '';
		position: absolute;
		inset: -7px;
		border: 2px solid var(--color-shell);
		pointer-events: none;
	}

	.piece:focus-visible,
	.thing:focus-visible,
	.room:focus-visible,
	.corner:focus-visible,
	.end:focus-visible {
		outline: 3px solid var(--color-drawing-room);
		outline-offset: 3px;
	}

	.piece span {
		position: relative;
		overflow: hidden;
		padding: 1px 3px;
		border-radius: var(--radius);
		background: var(--color-shell);
		font-size: 0.75rem;
		letter-spacing: 0.02em;
		line-height: 1.1;
		text-overflow: ellipsis;
		text-transform: none;
		white-space: nowrap;
		transform: rotate(calc(var(--turn) * -1));
		pointer-events: none;
	}

	.beside {
		position: absolute;
		z-index: 1;
		padding: 0 3px;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-shell);
		font-size: 0.75rem;
		line-height: 1.2;
		white-space: nowrap;
		pointer-events: none;
	}

	.beside.from-left {
		--across: -0.5rem;
	}

	.beside.from-right {
		--across: calc(-100% + 0.5rem);
	}

	.way polyline {
		fill: none;
		stroke: color-mix(in srgb, var(--color-drawing) 75%, transparent);
		stroke-width: 5px;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	.way .over {
		stroke: var(--color-drawing-room);
		stroke-width: 3px;
		stroke-dasharray: 8 6;
	}

	.stop {
		display: grid;
		position: absolute;
		z-index: 1;
		place-items: center;
		width: calc(1.35rem * var(--mark));
		height: calc(1.35rem * var(--mark));
		border: 2px solid var(--color-drawing);
		border-radius: 50%;
		background: var(--color-drawing-room);
		color: var(--color-drawing);
		font-size: calc(0.75rem * var(--mark));
		font-weight: 700;
		line-height: 1;
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	.stop.marked {
		background: var(--color-drawing-line);
	}

	.stop.bare {
		width: calc(1rem * var(--mark));
		height: calc(1rem * var(--mark));
	}

	.beside.narrow {
		border: 1px solid currentColor;
		background: var(--color-drawing);
		color: var(--color-drawing-room-text);
		font-size: calc(0.75rem * var(--mark));
		font-weight: 700;
		transform: translate(var(--across, -50%), calc(0.8rem * var(--mark)));
	}

	.beside.narrow.marked {
		z-index: 2;
		color: var(--color-drawing-line);
	}

	.beside.narrow.above {
		transform: translate(var(--across, -50%), calc(-100% - 0.8rem * var(--mark)));
	}

	/* A whole thumb's height of its own, not one that lies under the drawing. */
	.under {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		margin-block: -0.25rem;
	}

	/* Its row is pulled up instead. */
	.under .link.tap {
		margin-block: 0;
	}

	.under:not(:has(> :nth-child(2))) {
		margin-block: -0.75rem;
	}

	.spacer {
		height: 2.75rem;
		margin: -0.75rem 0;
	}

	/* Over everything on the drawing while the next tap says where. */
	.target {
		position: absolute;
		z-index: 4;
		/* The paper around the drawing too. */
		top: calc(-100% * var(--top));
		left: calc(-100% * var(--left));
		width: calc(100% * var(--across));
		height: calc(100% * var(--down));
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		cursor: crosshair;
	}

	.move {
		display: grid;
		gap: 0.35rem;
	}

	.move p {
		font-weight: 700;
	}

	.move .hint {
		font-weight: 400;
	}

	.move .hint:empty {
		display: none;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.ways [aria-disabled='true'] {
		opacity: 0.35;
		cursor: default;
	}

	.ways [aria-pressed='true'] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}

	.way {
		display: grid;
		place-items: center;
		width: 2.75rem;
		padding: 0;
		touch-action: manipulation;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}

	.way svg {
		width: 1.35rem;
		height: 1.35rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
	}

	.missing {
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	.missing {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
	}
</style>
