<script lang="ts">
	import { tick } from 'svelte';
	import { onDrawing, type Point } from '#lib/furniture.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import RoomPhotoLarge from './RoomPhotoLarge.svelte';
	import { ringNames, type RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * A photo of a room with the household's furniture drawn on it (spec 7.21), or with the
	 * rings that mark its far wall. Drawn on the device; the photo is sent nowhere.
	 */
	let {
		photos,
		chosen = $bindable()
	}: {
		photos: RoomPhotos;
		/** The piece chosen here or elsewhere on the page. */
		chosen: string | null;
	} = $props();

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
		dropped = false;
		node.setPointerCapture(event.pointerId);
		const onpointermove = (now: PointerEvent) => {
			const [dx, dy] = [now.clientX - x0, now.clientY - y0];
			// A tap that trembles is still a tap.
			if (!moved && Math.hypot(dx, dy) < 4) return;
			if (!moved) photos.begin(ring);
			moved = dropped = photos.dragging = true;
			again = false;
			dragged = ring;
			photos.put(ring, onDrawing({ x: start.x + dx / box.width, y: start.y + dy / box.height }));
		};
		const end = () => {
			dragged = null;
			photos.dragging = false;
			if (moved) photos.placed();
			node.removeEventListener('pointermove', onpointermove);
			node.removeEventListener('pointerup', end);
			node.removeEventListener('pointercancel', end);
		};
		node.addEventListener('pointermove', onpointermove);
		node.addEventListener('pointerup', end);
		node.addEventListener('pointercancel', end);
	}

	/** The last press was a drag, whose click must not choose the ring again. */
	let dropped = false;
	function pick(event: MouseEvent, ring: number) {
		if (!dropped || event.detail === 0) photos.ring = ring;
	}

	/** The chosen ring was pressed once more, and not dragged. */
	let again = false;
	/** A tap on the photo puts the ring in turn there, or a chosen one, also a tap within it. */
	function putAt(event: MouseEvent) {
		const { ring } = photos;
		if (!stage || photos.step !== 'rings' || ring === null) return;
		const within = (event.target as Element).closest('button');
		// A press on a key is no place on the photo.
		if (within && (!again || event.detail === 0)) return;
		const box = stage.getBoundingClientRect();
		photos.begin(ring);
		photos.put(
			ring,
			onDrawing({
				x: (event.clientX - box.left) / box.width,
				y: (event.clientY - box.top) / box.height
			})
		);
		photos.placed();
	}

	/** Where the arrow keys put a ring, for someone who cannot see it move. */
	let stepped = $state('');
	const percent = (share: number) => Math.round(share * 100);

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

	/** Each step begins with the photo in view, as what is asked and shown is about it. */
	let was = '';
	$effect(() => {
		const now = `${photos.key} ${photos.step} ${photos.refused}`;
		if (!photos.shape || !stage || now === was) return;
		was = now;
		// A phone needs the screen for what is under the photo too.
		stage.scrollIntoView({
			block: matchMedia('(min-width: 64rem)').matches ? 'nearest' : 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	});

	let large = $state<{ open: () => void }>();

	function choose(key: string) {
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
		<p><a class="tap" href={photos.viewing}>{m.fit_photo_to_viewing()}</a></p>
	{:else}
		<div class="pick">
			<h3 id="fit-photo-pick" tabindex="-1" {@attach back}>{m.fit_photo_pick()}</h3>
			<p>{m.fit_photo_pick_how()}</p>
			<ul aria-labelledby="fit-photo-pick">
				{#each photos.all as { key, small, src, name } (key)}
					{@const marked = photos.markedAs(key)}
					<li>
						<button
							type="button"
							aria-label={marked ? `${name}. ${m.fit_photo_marked({ room: marked })}` : name}
							onclick={() => choose(key)}
						>
							{#if small}
								<img src={small} alt="" loading="lazy" />
							{:else}
								<ListingPhoto {src} />
							{/if}
							{#if marked}<span>{m.fit_photo_marked({ room: marked })}</span>{/if}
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
		class:marking={photos.step === 'rings' && photos.ring !== null}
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
				alt=""
				draggable="false"
				referrerpolicy="no-referrer"
				{@attach load}
				onerror={() => (photos.missing = true)}
			/>
		{/key}
		{#if !photos.shape}
			<p class="wait" role="status">{m.fit_photo_photo_loading()}</p>
		{:else if photos.step === 'rings'}
			<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
				{#each photos.lines as [a, b], i (i)}
					{#each ['under', 'over'] as layer (layer)}
						<line class={layer} x1={a.x * 100} y1={a.y * 100} x2={b.x * 100} y2={b.y * 100} />
					{/each}
				{/each}
			</svg>
			{#each photos.asked as i (i)}
				{@const at = photos.pointOf(i)}
				<button
					type="button"
					class="ring"
					class:edge={i > 3}
					class:waiting={!photos.rings[i]}
					class:selected={photos.ring === i}
					style:left="{at.x * 100}%"
					style:top="{at.y * 100}%"
					aria-label={photos.rings[i]
						? ringNames()[i]
						: m.fit_photo_ring_waiting({ ring: ringNames()[i] })}
					aria-pressed={photos.ring === i}
					aria-describedby="fit-photo-keys"
					onclick={(event) => pick(event, i)}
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
		{:else if photos.step === 'shown'}
			{#await furniture()}
				<p class="wait" role="status">{m.fit_photo_loading()}</p>
			{:then { default: RoomFurniture }}
				<RoomFurniture {photos} bind:chosen {width} height={high} />
			{:catch}
				<p class="wait" role="status">{m.fit_photo_view_failed()}</p>
			{/await}
			<p class="rough">{m.fit_3d_rough()}</p>
			<button type="button" class="secondary enlarge" onclick={() => large?.open()}>
				{m.fit_photo_enlarge()}
			</button>
		{/if}
	</div>
	{#if photos.shape && photos.step === 'rings'}
		<p class="keys muted" id="fit-photo-keys">{m.fit_photo_keys()}</p>
		<p class="visually-hidden" role="status">{stepped}</p>
	{/if}
	{#if photos.step === 'shown'}<RoomPhotoLarge bind:this={large} {photos} />{/if}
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
		position: relative;
		display: block;
		width: 100%;
		min-height: 0;
		padding: 0;
		overflow: hidden;
		aspect-ratio: 4 / 3;
		border: 1px solid var(--color-border);
		background: var(--color-drawing);
	}

	li button span {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		padding: 0.2rem 0.4rem;
		overflow: hidden;
		background: var(--color-drawing);
		color: var(--color-drawing-room-text);
		font-family: var(--font-body);
		font-size: 0.8125rem;
		font-weight: 400;
		letter-spacing: 0;
		text-overflow: ellipsis;
		text-transform: none;
		white-space: nowrap;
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

	/* Beside its tools the photo may take what is under the header, as the page follows it there. */
	@media (min-width: 64rem) {
		.stage {
			--most: max(16rem, 100svh - var(--app-tabs-height) - 13rem);
			scroll-margin-bottom: 0.75rem;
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

	.enlarge {
		position: absolute;
		right: 0.5rem;
		bottom: 0.5rem;
		border-color: transparent;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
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
