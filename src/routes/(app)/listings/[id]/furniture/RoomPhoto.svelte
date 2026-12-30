<script lang="ts">
	import { tick } from 'svelte';
	import { onDrawing, type Point } from '#lib/furniture.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * A photo of a room with the household's furniture drawn on it (spec 7.21), or with the
	 * rings that mark its far wall. Drawn on the device; the photo is sent nowhere.
	 */
	let {
		photos,
		chosen
	}: {
		photos: RoomPhotos;
		/** The piece chosen elsewhere on the page. */
		chosen: string | null;
	} = $props();

	const RINGS = $derived([
		m.fit_photo_corner_floor_left(),
		m.fit_photo_corner_floor_right(),
		m.fit_photo_corner_ceiling_left(),
		m.fit_photo_corner_ceiling_right(),
		m.fit_photo_edge_left(),
		m.fit_photo_edge_right()
	]);

	let stage = $state<HTMLElement>();
	let width = $state(0);
	let high = $state(0);

	/** Reads the photo's shape, also when it had loaded before. */
	function load(node: HTMLImageElement) {
		const read = () => (photos.shape = node.naturalWidth / node.naturalHeight || null);
		if (node.complete && node.naturalWidth > 0) read();
		node.addEventListener('load', read);
		return () => node.removeEventListener('load', read);
	}

	/** The ring being dragged, so that what is under the finger is shown enlarged beside it. */
	let dragged = $state<number | null>(null);
	const CLOSER = 3;

	function drag(event: PointerEvent & { currentTarget: HTMLElement }, ring: number) {
		if (event.button !== 0 || !event.isPrimary || !stage) return;
		again = photos.ring === ring;
		photos.ring = ring;
		const node = event.currentTarget;
		const box = stage.getBoundingClientRect();
		const start = photos.pointOf(ring);
		const [x0, y0] = [event.clientX, event.clientY];
		let moved = false;
		node.setPointerCapture(event.pointerId);
		const onpointermove = (now: PointerEvent) => {
			const [dx, dy] = [now.clientX - x0, now.clientY - y0];
			// A tap that trembles is still a tap.
			if (!moved && Math.hypot(dx, dy) < 4) return;
			if (!moved) photos.begin(ring);
			moved = true;
			again = false;
			dragged = ring;
			photos.put(ring, onDrawing({ x: start.x + dx / box.width, y: start.y + dy / box.height }));
		};
		const end = () => {
			dragged = null;
			if (moved) photos.keep();
			node.removeEventListener('pointermove', onpointermove);
			node.removeEventListener('pointerup', end);
			node.removeEventListener('pointercancel', end);
		};
		node.addEventListener('pointermove', onpointermove);
		node.addEventListener('pointerup', end);
		node.addEventListener('pointercancel', end);
	}

	/** The chosen ring was pressed once more, and not dragged. */
	let again = false;
	/** A tap on the photo puts the chosen ring there, also a tap within that ring. */
	function putAt(event: MouseEvent) {
		if (!stage || !photos.marking) return;
		const within = (event.target as Element).closest('button');
		// A press on a key is no place on the photo.
		if (within && (!again || event.detail === 0)) return;
		const box = stage.getBoundingClientRect();
		photos.begin(photos.ring);
		photos.put(
			photos.ring,
			onDrawing({
				x: (event.clientX - box.left) / box.width,
				y: (event.clientY - box.top) / box.height
			})
		);
		photos.keep();
	}

	/** Where the arrow keys put a ring, for someone who cannot see it move. */
	let stepped = $state('');
	const percent = (share: number) => Math.round(share * 100);
	const height = $derived(
		photos.fit?.camera.ceiling.toLocaleString(getLocale(), {
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
	);

	/** three.js is only fetched here, while the rings are being placed. */
	const furniture = () => import('./RoomFurniture.svelte');
	$effect(() => {
		// Tried again, and what is wrong is said, once the furniture is asked for.
		if (photos.photo) void furniture().catch(() => {});
	});

	/** The photos to pick from are back, and the button that brought them is gone. */
	function back(node: HTMLElement) {
		if (photos.returned) node.focus({ preventScroll: true });
		photos.returned = false;
	}

	/** Stands where the photo was: the keyboard's place, too, unless it is somewhere else. */
	function instead(node: HTMLElement) {
		if (document.activeElement === document.body) node.focus({ preventScroll: true });
	}

	function draws3d(): boolean {
		const context = document.createElement('canvas').getContext('webgl2');
		context?.getExtension('WEBGL_lose_context')?.loseContext();
		return context !== null;
	}

	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1]
	};
	function press(event: KeyboardEvent, ring: number, at: Point) {
		const way = ARROWS[event.key];
		if (!way) return;
		event.preventDefault();
		photos.ring = ring;
		photos.begin(ring, true);
		const by = event.shiftKey ? 0.02 : 0.002;
		photos.put(
			ring,
			onDrawing({ x: at.x + way[0] * by, y: at.y + way[1] * by * (photos.shape ?? 1) })
		);
		photos.keep();
		const { x, y } = photos.pointOf(ring);
		stepped = m.fit_photo_ring_at({ x: percent(x), y: percent(y) });
	}

	const loupe = $derived(dragged === null ? null : photos.pointOf(dragged));

	/** The button may go away with what it did: the ring it moved takes the keyboard's place. */
	const toRing = () =>
		void tick().then(() =>
			stage?.querySelectorAll<HTMLElement>('.ring')[photos.ring]?.focus({ preventScroll: true })
		);
	function undo() {
		photos.undo();
		if (!photos.undoable) toRing();
	}
	function skip() {
		photos.skip();
		toRing();
	}

	function choose(key: string) {
		// Said before any ring is placed.
		photos.unsupported = !draws3d();
		photos.choose(key);
		// The strip of photos goes away, and the keyboard's place with it.
		void tick().then(() => stage?.focus({ preventScroll: true }));
	}
</script>

{#if photos.unsupported}
	<p role="status">{m.fit_3d_unsupported()}</p>
{:else if !photos.photo}
	{#if photos.all.length === 0}
		<p>{m.fit_photo_none()}</p>
	{:else}
		<div class="pick">
			<h3 id="fit-photo-pick" tabindex="-1" {@attach back}>{m.fit_photo_pick()}</h3>
			<p>{m.fit_photo_pick_how()}</p>
			<ul aria-labelledby="fit-photo-pick">
				{#each photos.all as { key, small, src, name } (key)}
					<li>
						<button type="button" aria-label={name} onclick={() => choose(key)}>
							{#if small}
								<img src={small} alt="" loading="lazy" />
							{:else}
								<ListingPhoto {src} />
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{:else if photos.missing}
	<p role="status" tabindex="-1" {@attach instead}>{m.fit_photo_failed()}</p>
{:else}
	<!-- The rings are buttons, which the arrow keys move; a tap beside them is for a finger. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<div
		class="stage"
		class:marking={photos.marking}
		style:--shape={photos.shape ?? 4 / 3}
		role="group"
		aria-label={photos.photo.name}
		tabindex="-1"
		bind:this={stage}
		bind:clientWidth={width}
		bind:clientHeight={high}
		onclick={putAt}
	>
		{#key photos.photo.key}
			<img
				src={photos.photo.src}
				alt={photos.photo.name}
				draggable="false"
				referrerpolicy="no-referrer"
				{@attach load}
				onerror={() => (photos.missing = true)}
			/>
		{/key}
		{#if !photos.shape}
			<p class="wait" role="status">{m.fit_photo_photo_loading()}</p>
		{:else if photos.marking}
			<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
				{#each photos.lines as [a, b], i (i)}
					{#each ['under', 'over'] as layer (layer)}
						<line class={layer} x1={a.x * 100} y1={a.y * 100} x2={b.x * 100} y2={b.y * 100} />
					{/each}
				{/each}
			</svg>
			{#each RINGS as label, i (i)}
				{@const at = photos.pointOf(i)}
				<button
					type="button"
					class="ring"
					class:edge={i > 3}
					class:waiting={i > 3 && !photos.rings[i]}
					class:selected={photos.ring === i}
					style:left="{at.x * 100}%"
					style:top="{at.y * 100}%"
					aria-label={label}
					aria-pressed={photos.ring === i}
					aria-describedby="fit-photo-keys"
					onclick={() => (photos.ring = i)}
					onpointerdown={(event) => drag(event, i)}
					onkeydown={(event) => press(event, i, at)}
				></button>
			{/each}
			{#if loupe}
				<div class="loupe" class:right={loupe.x < 0.5} aria-hidden="true">
					<img
						src={photos.photo.src}
						alt=""
						referrerpolicy="no-referrer"
						style:width="{width * CLOSER}px"
						style:height="{high * CLOSER}px"
						style:left="calc(50% - {loupe.x * width * CLOSER}px)"
						style:top="calc(50% - {loupe.y * high * CLOSER}px)"
					/>
				</div>
			{/if}
		{:else}
			{#await furniture()}
				<p class="wait" role="status">{m.fit_photo_loading()}</p>
			{:then { default: RoomFurniture }}
				<RoomFurniture {photos} {chosen} {width} height={high} />
			{:catch}
				<p class="wait" role="status">{m.fit_photo_view_failed()}</p>
			{/await}
			<p class="rough">{m.fit_3d_rough()}</p>
		{/if}
	</div>
	{#if photos.shape && photos.marking}
		<!-- Right under the photo, so that it is seen while a ring is dragged. -->
		<div class="said" role="status" aria-busy={dragged !== null}>
			{#if photos.marks && !photos.fit}
				<p class="error">{photos.ordered ? m.fit_photo_unlikely() : m.fit_photo_order()}</p>
			{:else if photos.fit}
				<p><strong>{m.fit_photo_check({ height: height ?? '' })}</strong></p>
				{#if photos.fit.unlikely}<p class="error">{m.fit_photo_unlikely()}</p>{/if}
			{/if}
		</div>
		{#if photos.undoable || photos.skippable}
			<div class="moves">
				{#if photos.undoable}
					<button type="button" class="link" onclick={undo}>{m.fit_photo_undo()}</button>
				{/if}
				{#if photos.skippable}
					<button type="button" class="link" onclick={skip}>{m.fit_photo_skip()}</button>
				{/if}
			</div>
		{/if}
		<p class="keys muted" id="fit-photo-keys">{m.fit_photo_keys()}</p>
		<p class="visually-hidden" role="status">{stepped}</p>
	{/if}
{/if}

<style>
	.pick {
		display: grid;
		gap: 0.75rem;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin: 0;
	}

	li button {
		display: block;
		width: 100%;
		min-height: 0;
		padding: 0;
		overflow: hidden;
		aspect-ratio: 4 / 3;
		border: 1px solid var(--color-border);
		background: var(--color-drawing);
	}

	li button :global(img) {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	/* The whole photo fits, whatever its shape; it may be higher than a drawing, to be marked well. */
	.stage {
		--most: max(16rem, 62svh);
		position: relative;
		overflow: hidden;
		width: min(100%, var(--most) * var(--shape));
		margin-inline: auto;
		aspect-ratio: var(--shape);
		border-radius: var(--radius);
		background: var(--color-drawing);
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}

	/* Beside the tools the check of the rings under it still fits on the screen. */
	@media (min-width: 64rem) {
		.stage {
			--most: max(16rem, min(62svh, 100svh - 31rem));
		}
	}

	.stage:focus:not(:focus-visible) {
		outline: none;
	}

	.stage.marking {
		cursor: crosshair;
	}

	.stage > img,
	svg {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
	}

	svg {
		pointer-events: none;
	}

	/* Seen on a light wall and on a dark floor. */
	line {
		vector-effect: non-scaling-stroke;
	}

	.under {
		stroke: rgb(0 0 0 / 0.55);
		stroke-width: 4px;
	}

	.over {
		stroke: #fff;
		stroke-width: 1.5px;
	}

	.ring {
		position: absolute;
		/* Not larger with larger text: the photo is not either, and its corners must be seen. */
		width: 44px;
		height: 44px;
		min-height: 0;
		padding: 0;
		border: 2px solid #fff;
		border-radius: 50%;
		background: radial-gradient(circle, #fff 0 1.5px, rgb(0 0 0 / 0.7) 2px 3px, transparent 3.5px);
		box-shadow:
			0 0 0 2px rgb(0 0 0 / 0.65),
			inset 0 0 0 1px rgb(0 0 0 / 0.4);
		transform: translate(-50%, -50%);
		touch-action: none;
		cursor: grab;
	}

	.ring:active {
		cursor: grabbing;
	}

	.ring.edge {
		border-style: dashed;
	}

	.ring.waiting {
		background-color: rgb(0 0 0 / 0.35);
	}

	.ring.selected {
		border-width: 4px;
	}

	.ring:focus-visible {
		outline: 3px solid #fff;
		outline-offset: 3px;
	}

	.loupe {
		position: absolute;
		z-index: 2;
		top: 0.5rem;
		left: 0.5rem;
		overflow: hidden;
		width: 7rem;
		height: 7rem;
		border: 3px solid #fff;
		border-radius: 50%;
		box-shadow: 0 0 0 2px rgb(0 0 0 / 0.65);
		pointer-events: none;
	}

	.loupe.right {
		right: 0.5rem;
		left: auto;
	}

	.loupe img {
		position: absolute;
		max-width: none;
	}

	/* A cross where the ring's middle is. */
	.loupe::after {
		position: absolute;
		inset: 0;
		background:
			linear-gradient(#fff, #fff) center / 1px 1.5rem no-repeat,
			linear-gradient(#fff, #fff) center / 1.5rem 1px no-repeat;
		mix-blend-mode: difference;
		content: '';
	}

	.wait {
		position: absolute;
		right: 0.5rem;
		bottom: 0.5rem;
		left: 0.5rem;
		padding: 0.5rem;
		background: var(--color-drawing);
		color: var(--color-drawing-room-text);
	}

	.said {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	/* Said when it fills; until then it takes no row, but is there for screen readers. */
	.said:not(:has(*)) {
		position: absolute;
	}

	.moves {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}

	.moves .link {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.keys {
		display: none;
		margin-top: 0.75rem;
		font-size: 0.875rem;
	}

	@media (hover: hover) and (pointer: fine) {
		.keys {
			display: block;
		}
	}

	.rough {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		margin: 0;
		padding: 1px 6px;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
		font-size: 0.875rem;
		pointer-events: none;
	}
</style>
