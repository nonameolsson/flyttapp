<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import {
		movedRoom,
		onDrawing,
		resizedRoom,
		roomAt,
		roomCm,
		turned,
		type Furniture,
		type Place,
		type Point,
		type Room
	} from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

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
		showRooms = true,
		correcting = false,
		room = $bindable(null),
		onmove,
		onroom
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
		showRooms?: boolean;
		/** The rooms can be moved and resized, and the furniture is put aside. */
		correcting?: boolean;
		/** Which room is chosen while correcting. */
		room?: number | null;
		onroom?: (index: number, room: Room) => void;
	} = $props();

	let board = $state<HTMLElement>();
	let view = $state<HTMLElement>();
	let boardPx = $state(0);
	let enlarged = $state(false);
	let failed = $state(false);
	let attempt = $state(0);

	/** One centimetre in reality, in pixels on the screen. */
	const px = $derived(drawingCm ? boardPx / drawingCm : 0);
	/** How much larger than usual the text is, for the labels that must fit. */
	const text = $derived(
		boardPx ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 : 1
	);
	/** A finger needs this much to hit a small piece. */
	const TOUCH_PX = 36;

	/** Reads the drawing's shape, also when it had loaded before the page woke up. */
	function shape(photo: HTMLImageElement) {
		const read = () => {
			if (photo.naturalWidth > 0) ratio = photo.naturalWidth / photo.naturalHeight;
		};
		if (photo.complete) {
			read();
			if (photo.naturalWidth === 0) failed = true;
		}
		photo.addEventListener('load', read);
		return () => photo.removeEventListener('load', read);
	}

	function retry() {
		failed = false;
		attempt += 1;
	}

	/** Twice the size, with the middle of what was seen still in the middle. */
	async function enlarge() {
		if (!view) return;
		const x = (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth;
		const y = (view.scrollTop + view.clientHeight / 2) / view.scrollHeight;
		enlarged = !enlarged;
		await tick();
		view.scrollLeft = x * view.scrollWidth - view.clientWidth / 2;
		view.scrollTop = y * view.scrollHeight - view.clientHeight / 2;
	}

	/** Follows a finger or mouse from where it took hold, so nothing jumps to it. */
	function drag(from: () => Point, move: (to: Point, done: boolean) => void) {
		return (event: PointerEvent & { currentTarget: HTMLElement }) => {
			if (event.button !== 0 || !event.isPrimary || !board) return;
			const node = event.currentTarget;
			const start = from();
			const [x0, y0] = [event.clientX, event.clientY];
			const box = board.getBoundingClientRect();
			let moved = false;
			node.setPointerCapture(event.pointerId);
			const at = (now: PointerEvent) =>
				onDrawing({
					x: start.x + (now.clientX - x0) / box.width,
					y: start.y + (now.clientY - y0) / box.height
				});
			const onpointermove = (now: PointerEvent) => {
				// A tap that trembles is still a tap.
				if (!moved && Math.hypot(now.clientX - x0, now.clientY - y0) < 4) return;
				moved = true;
				move(at(now), false);
			};
			const end = (now: PointerEvent) => {
				node.removeEventListener('pointermove', onpointermove);
				node.removeEventListener('pointerup', end);
				node.removeEventListener('pointercancel', end);
				// The phone took the finger over: back to where it was.
				if (moved) move(now.type === 'pointerup' ? at(now) : start, true);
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
		return onDrawing({ x: from.x + way[0] * by, y: from.y + way[1] * by * ratio });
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
	function sizeOf(of: Room): string {
		if (!drawingCm || !ratio) return '';
		const { width, depth } = roomCm(of, drawingCm, ratio);
		return m.fit_room_size({ width: metres(width), depth: metres(depth) });
	}
	const cornerOf = (of: Room, corner: 0 | 1): Point =>
		corner === 0 ? { x: of.x1, y: of.y1 } : { x: of.x2, y: of.y2 };
	const chosenRoom = $derived(correcting && room !== null ? (rooms[room] ?? null) : null);

	const ends = $derived([m.fit_line_start(), m.fit_line_end()]);

	/** Which end of the line the arrows move. */
	let end = $state<0 | 1>(0);
	/** The corner that was chosen, and of which room; the whole room otherwise. */
	let grip = $state<{ room: number; corner: 0 | 1 } | null>(null);
	const chosenCorner = $derived(grip && grip.room === room ? grip.corner : null);
	const chosenPiece = $derived(pieces.find(({ piece }) => piece.id === selected) ?? null);

	function pickRoom(index: number) {
		room = index;
		grip = null;
	}

	type Held = {
		key: string;
		/** Said above the arrows, unless the page already names it. */
		caption: string | null;
		name: string;
		at: Point;
		put: (to: Point) => void;
		/** What a screen reader hears after a move. */
		now: () => string;
	};
	const whereIs = ({ x, y }: Point) =>
		drawingCm && ratio
			? m.fit_now_at({ x: metres(x * drawingCm), y: metres((y * drawingCm) / ratio) })
			: m.fit_now_share({ x: Math.round(x * 100), y: Math.round(y * 100) });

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
			const name =
				corner === null
					? area.name
					: corner === 0
						? m.fit_room_corner_start({ name: area.name })
						: m.fit_room_corner_end({ name: area.name });
			return {
				key: `room-${i}-${corner}`,
				caption: name,
				name,
				at,
				put: (to) =>
					onroom?.(
						i,
						corner === null
							? movedRoom(area, onDrawing({ x: to.x - w / 2, y: to.y - h / 2 }))
							: resizedRoom(area, corner, to)
					),
				now: () => `${m.fit_room_label({ name, size: sizeOf(area) })}. ${whereIs(at)}`
			};
		}
		if (!chosenPiece) return null;
		const { piece, place } = chosenPiece;
		return {
			key: piece.id,
			caption: null,
			name: piece.name,
			at: place,
			put: (to) => onmove(piece.id, { ...to, turn: place.turn }, true),
			now: () => {
				const within = roomAt(place, rooms);
				return [
					m.fit_now_turned({ name: piece.name, turn: place.turn }),
					within ? m.fit_now_in({ room: within.name }) : '',
					whereIs(place)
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
	onDestroy(() => clearTimeout(saying));

	/** An arrow under the drawing moves this far; before the scale is known, a share of it. */
	const ARROW_CM = 10;
	const ARROW_SHARE = 0.005;
	const WAYS = $derived([
		{ way: ARROWS.ArrowLeft, label: m.fit_left(), turn: 180 },
		{ way: ARROWS.ArrowUp, label: m.fit_up(), turn: 270 },
		{ way: ARROWS.ArrowDown, label: m.fit_down(), turn: 90 },
		{ way: ARROWS.ArrowRight, label: m.fit_right(), turn: 0 }
	]);
	function nudge([x, y]: [number, number]) {
		if (!held || !ratio) return;
		const by = drawingCm ? ARROW_CM / drawingCm : ARROW_SHARE;
		held.put(onDrawing({ x: held.at.x + x * by, y: held.at.y + y * by * ratio }));
		tell();
	}

	/** What the next tap on the drawing moves; choosing something else ends it. */
	let aim = $state<string | null>(null);
	const aiming = $derived(held !== null && aim === held.key);
	let aimButton = $state<HTMLButtonElement>();
	function putAt(event: MouseEvent) {
		if (!held || !board) return;
		const box = board.getBoundingClientRect();
		held.put(
			onDrawing({
				x: (event.clientX - box.left) / box.width,
				y: (event.clientY - box.top) / box.height
			})
		);
		aim = null;
		tell();
		aimButton?.focus({ preventScroll: true });
	}
</script>

<div class="board-frame">
	{#if failed}
		<div class="missing">
			<p role="status">{m.floor_plan_failed()}</p>
			<button type="button" class="secondary" onclick={retry}>{m.error_retry()}</button>
		</div>
	{:else}
		<div class="view" bind:this={view}>
			<div
				class="board"
				class:enlarged
				style:--ratio={ratio ?? 1}
				bind:this={board}
				bind:clientWidth={boardPx}
			>
				{#key attempt}
					<img
						{src}
						{alt}
						draggable="false"
						referrerpolicy="no-referrer"
						{@attach shape}
						onerror={() => (failed = true)}
					/>
				{/key}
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
							aria-describedby="fit-line-keys"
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
							aria-describedby="fit-line-keys"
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
							{#if area.name.trim() && (area.x2 - area.x1) * boardPx >= 34 * text}
								<span class="name">{area.name}</span>
							{/if}
						</button>
					{/each}
					{#if chosenRoom && room !== null}
						{@const [area, i] = [chosenRoom, room]}
						{#each [0, 1] as const as corner (corner)}
							{@const at = cornerOf(area, corner)}
							<button
								type="button"
								class="corner"
								class:last={corner === 1}
								class:selected={chosenCorner === corner}
								style:left="{at.x * 100}%"
								style:top="{at.y * 100}%"
								aria-label={corner === 0
									? m.fit_room_corner_start({ name: area.name })
									: m.fit_room_corner_end({ name: area.name })}
								aria-pressed={chosenCorner === corner}
								aria-describedby="fit-line-keys"
								onclick={() => (grip = { room: i, corner })}
								onpointerdown={(event) => {
									grip = { room: i, corner };
									drag(
										() => cornerOf(area, corner),
										(to) => onroom?.(i, resizedRoom(area, corner, to))
									)(event);
								}}
								onkeydown={(event) => {
									const to = step(event, at, 0.002);
									if (!to) return;
									grip = { room: i, corner };
									onroom?.(i, resizedRoom(area, corner, to));
									tell();
								}}
							></button>
						{/each}
					{/if}
				{:else if ratio && drawingCm}
					{#each showRooms ? rooms : [] as area, i (i)}
						{@const w = (area.x2 - area.x1) * boardPx}
						<!-- The page lists the same rooms and sizes as text. -->
						<div
							class="room still"
							aria-hidden="true"
							style:left="{area.x1 * 100}%"
							style:top="{area.y1 * 100}%"
							style:width="{(area.x2 - area.x1) * 100}%"
							style:height="{(area.y2 - area.y1) * 100}%"
						>
							{#if w >= 74 * text && ((area.y2 - area.y1) * boardPx) / ratio >= 30 * text}
								<span class="size">{sizeOf(area)}</span>
							{/if}
						</div>
					{/each}
					{#each pieces as { piece, place } (piece.id)}
						{@const w = piece.width_cm * px}
						{@const d = piece.depth_cm * px}
						{@const upright = place.turn % 180 > 45 && place.turn % 180 < 135}
						<button
							type="button"
							class="piece"
							class:selected={selected === piece.id}
							style:left="{place.x * 100}%"
							style:top="{place.y * 100}%"
							style:width="{w}px"
							style:height="{d}px"
							style:--turn="{place.turn}deg"
							style:--reach-x="{Math.min(0, (w - TOUCH_PX) / 2)}px"
							style:--reach-y="{Math.min(0, (d - TOUCH_PX) / 2)}px"
							aria-label={m.fit_piece_label({
								name: piece.name,
								width: piece.width_cm,
								depth: piece.depth_cm
							})}
							aria-pressed={selected === piece.id}
							aria-describedby="fit-piece-keys"
							onclick={() => (selected = piece.id)}
							onpointerdown={(event) => {
								selected = piece.id;
								drag(
									() => place,
									(to, done) => onmove(piece.id, { ...to, turn: place.turn }, done)
								)(event);
							}}
							onkeydown={(event) => pieceKey(event, piece.id, place)}
						>
							{#if (upright ? d : w) >= 34 * text && (upright ? w : d) >= 14 * text}
								<span style:max-width="{upright ? d : w}px">{piece.name}</span>
							{/if}
						</button>
					{/each}
				{/if}
				{#if aiming}
					<!-- Only for a tap: with a keyboard the arrows do the same. -->
					<button type="button" class="target" tabindex="-1" aria-hidden="true" onclick={putAt}
					></button>
				{/if}
			</div>
		</div>
		{#if ratio}
			<button type="button" class="link tap" aria-pressed={enlarged} onclick={enlarge}>
				{enlarged ? m.fit_smaller() : m.fit_larger()}
			</button>
		{/if}
		{#if ratio && held}
			<div class="move" role="group" aria-label={m.fit_move({ name: held.name })}>
				{#if held.caption}<p>{m.fit_move({ name: held.caption })}</p>{/if}
				<div class="ways">
					{#each WAYS as { way, label, turn } (turn)}
						<button
							type="button"
							class="secondary way"
							aria-label={label}
							onclick={() => nudge(way)}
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
						onclick={() => (aim = aiming ? null : (held?.key ?? null))}
					>
						{m.fit_aim()}
					</button>
				</div>
				<p class="hint" role="status">{aiming ? m.fit_aim_how({ name: held.name }) : ''}</p>
			</div>
		{/if}
	{/if}
	<p class="visually-hidden" role="status">{said}</p>
	<p id="fit-line-keys" hidden>{m.fit_line_keys()}</p>
	<p id="fit-piece-keys" hidden>{m.fit_piece_keys()}</p>
</div>

<style>
	.view {
		overflow: auto;
		max-height: 75svh;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
	}

	/* The whole drawing fits in the view, whatever its shape. */
	.board {
		--fits: min(100%, 74svh * var(--ratio));
		position: relative;
		width: var(--fits);
		margin-inline: auto;
		overflow: hidden;
	}

	.board.enlarged {
		width: calc(var(--fits) * 2);
	}

	img {
		display: block;
		width: 100%;
		aspect-ratio: var(--ratio);
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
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

	.end,
	.piece {
		position: absolute;
		min-height: 0;
		padding: 0;
		touch-action: none;
		cursor: grab;
	}

	.end:active,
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
		align-items: end;
		border: 1px dashed var(--color-drawing-room);
		background: none;
		pointer-events: none;
	}

	.room.selected {
		z-index: 1;
		background: color-mix(in srgb, var(--color-drawing-room) 22%, transparent);
		/* Until it is chosen, a finger on a room scrolls the page. */
		touch-action: none;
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
	.corner {
		position: absolute;
		z-index: 2;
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
		inset: -1.5rem -0.4rem -0.4rem -1.5rem;
	}

	.corner.last::before {
		inset: -0.4rem -1.5rem -1.5rem -0.4rem;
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

	.link {
		margin: 0;
	}

	/* Over everything on the drawing while the next tap says where. */
	.target {
		position: absolute;
		z-index: 3;
		inset: 0;
		width: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		cursor: crosshair;
	}

	.move {
		margin-block: 0.5rem 0.75rem;
	}

	.move p {
		margin: 0 0 0.35rem;
		font-weight: 700;
	}

	.move .hint {
		margin: 0.35rem 0 0;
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

	.ways [aria-pressed='true'] {
		border-width: 2px;
		background: color-mix(in srgb, var(--color-keyline) 15%, transparent);
	}

	.way {
		display: grid;
		place-items: center;
		width: 2.75rem;
		padding: 0;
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

	.missing p {
		margin: 0 0 0.5rem;
	}
</style>
