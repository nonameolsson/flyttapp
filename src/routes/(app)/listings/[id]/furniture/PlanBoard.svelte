<script lang="ts">
	import { tick } from 'svelte';
	import { onDrawing, turned, type Furniture, type Place, type Point } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The drawing with either the measuring line or the furniture on it (spec
	 * 7.21). Everything on it is a button laid over the picture, so it can be
	 * dragged with a finger or a mouse, or moved with the arrow keys.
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
		onmove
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
	} = $props();

	let board = $state<HTMLElement>();
	let view = $state<HTMLElement>();
	let boardPx = $state(0);
	let enlarged = $state(false);
	let failed = $state(false);
	let attempt = $state(0);

	/** One centimetre in reality, in pixels on the screen. */
	const px = $derived(drawingCm ? boardPx / drawingCm : 0);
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
				if (moved) move(now.type === 'pointerup' ? at(now) : from(), true);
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
			return;
		}
		const to = step(event, place, 5 / (drawingCm ?? 1000));
		if (!to) return;
		selected = id;
		onmove(id, { ...to, turn: place.turn }, true);
	}

	const ends = $derived([m.fit_line_start(), m.fit_line_end()]);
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
					{#each line as end, i (i)}
						<button
							type="button"
							class="end"
							style:left="{end.x * 100}%"
							style:top="{end.y * 100}%"
							aria-label={ends[i]}
							aria-describedby="fit-line-keys"
							onpointerdown={drag(
								() => line[i],
								(to) => (line[i] = to)
							)}
							onkeydown={(event) => {
								const to = step(event, end, 0.002);
								if (to) line[i] = to;
							}}
						></button>
					{/each}
				{:else if ratio && drawingCm}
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
							{#if (upright ? d : w) >= 34 && (upright ? w : d) >= 14}
								<span style:max-width="{upright ? d : w}px">{piece.name}</span>
							{/if}
						</button>
					{/each}
				{/if}
			</div>
		</div>
		{#if ratio}
			<button type="button" class="link tap" aria-pressed={enlarged} onclick={enlarge}>
				{enlarged ? m.fit_smaller() : m.fit_larger()}
			</button>
		{/if}
	{/if}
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

	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}

	/* On the drawing's own white in every scheme, so its colours do not follow dark mode. */
	line {
		stroke: #b3261e;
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
		border: 2px solid #b3261e;
		border-radius: 50%;
		background: radial-gradient(circle, #b3261e 0 2px, rgb(179 38 30 / 0.1) 2.5px);
		transform: translate(-50%, -50%);
	}

	.piece {
		display: grid;
		place-items: center;
		border: 2px solid var(--color-shell);
		border-radius: 2px;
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

	.piece:focus-visible,
	.end:focus-visible {
		outline: 3px solid #1a5fb4;
		outline-offset: 3px;
	}

	.piece span {
		position: relative;
		overflow: hidden;
		padding: 1px 3px;
		border-radius: 2px;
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

	.missing {
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	.missing p {
		margin: 0 0 0.5rem;
	}
</style>
