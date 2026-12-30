<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		DirectionalLight,
		Group,
		HemisphereLight,
		Mesh,
		PerspectiveCamera,
		PlaneGeometry,
		Scene,
		ShadowMaterial,
		WebGLRenderer,
		type MeshLambertMaterial
	} from 'three';
	import { onDrawing, type Point } from '#lib/furniture.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { fovOf, wallOf } from '#lib/photo-camera.ts';
	import { paint, pieceGroup } from '#lib/plan-scene.ts';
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
	const seen = $derived(photos.standing.filter(({ shown }) => shown));

	let stage = $state<HTMLElement>();
	let canvas = $state<HTMLCanvasElement>();
	let width = $state(0);
	let height = $state(0);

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
			moved = true;
			again = false;
			dragged = ring;
			photos.put(ring, onDrawing({ x: start.x + dx / box.width, y: start.y + dy / box.height }));
		};
		const end = () => {
			dragged = null;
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
		photos.put(
			photos.ring,
			onDrawing({
				x: (event.clientX - box.left) / box.width,
				y: (event.clientY - box.top) / box.height
			})
		);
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
		const by = event.shiftKey ? 0.02 : 0.002;
		photos.put(
			ring,
			onDrawing({ x: at.x + way[0] * by, y: at.y + way[1] * by * (photos.shape ?? 1) })
		);
	}

	const scene = new Scene();
	const camera = new PerspectiveCamera(50, 1, 0.05, 60);
	const furniture = new Group();
	const sun = new DirectionalLight(0xffffff, 1.6);
	/** As large as the room: only the furniture's shadow shows, on the photo's own floor. */
	const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.35 }));
	floor.rotation.x = -Math.PI / 2;
	floor.receiveShadow = true;
	sun.position.set(1.5, 6, 3);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	sun.shadow.normalBias = 0.03;
	Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.1, far: 30 });
	scene.add(furniture, floor, sun, new HemisphereLight(0xffffff, 0xb8aa98, 2.3));

	let renderer: WebGLRenderer | undefined;
	let paints = $state.raw<Record<'piece' | 'chosen', MeshLambertMaterial>>();
	function start(node: HTMLCanvasElement) {
		try {
			renderer = new WebGLRenderer({ canvas: node, antialias: true, alpha: true });
		} catch {
			photos.unsupported = true;
			return;
		}
		renderer.shadowMap.enabled = true;
		paints = { piece: paint('--color-model-piece'), chosen: paint('--color-light') };
		return () => {
			renderer?.dispose();
			// A browser keeps only a few alive, and each look at the rings makes a new one.
			renderer?.forceContextLoss();
			renderer = undefined;
		};
	}
	onMount(() => () => {
		for (const material of Object.values(paints ?? {})) material.dispose();
		floor.geometry.dispose();
		floor.material.dispose();
		sun.dispose();
	});

	// Drawn only when something has changed.
	$effect(() => {
		const { fit, shape, marking, standing, ground, side } = photos;
		if (!paints || !canvas || !fit || !shape || !ground || marking || !width || !height) return;
		furniture.clear();
		for (const { piece, x, z, turn } of standing) {
			const group = pieceGroup(piece, piece.id === chosen ? paints.chosen : paints.piece);
			group.position.set(x, 0, z);
			group.rotation.y = turn;
			furniture.add(group);
		}
		const wall = wallOf(ground, side);
		floor.scale.set(wall.width, wall.depth, 1);
		floor.position.z = wall.depth / 2;
		const { x, y, z, yaw, pitch, roll } = fit.camera;
		camera.position.set(x, y, z);
		camera.rotation.set(pitch, yaw, roll, 'YXZ');
		camera.fov = fovOf(fit.camera, shape);
		camera.aspect = shape;
		camera.updateProjectionMatrix();
		const frame = requestAnimationFrame(() => {
			renderer?.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer?.setSize(width, height, false);
			renderer?.render(scene, camera);
		});
		return () => cancelAnimationFrame(frame);
	});

	const loupe = $derived(dragged === null ? null : photos.pointOf(dragged));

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
	{:else}
		<div class="pick">
			<h3 id="fit-photo-pick">{m.fit_photo_pick()}</h3>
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
	<p role="status">{m.fit_photo_failed()}</p>
{:else}
	<!-- The rings are buttons, which the arrow keys move; a tap beside them is for a finger. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		class="stage"
		class:marking={photos.marking}
		style:--shape={photos.shape ?? 4 / 3}
		tabindex="-1"
		bind:this={stage}
		bind:clientWidth={width}
		bind:clientHeight={height}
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
		{#if photos.shape && photos.marking}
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
					class:waiting={i > 3 && !photos.edges[i - 4]}
					class:selected={photos.ring === i}
					style:left="{at.x * 100}%"
					style:top="{at.y * 100}%"
					aria-label={label}
					aria-pressed={photos.ring === i}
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
						style:height="{height * CLOSER}px"
						style:left="calc(50% - {loupe.x * width * CLOSER}px)"
						style:top="calc(50% - {loupe.y * height * CLOSER}px)"
					/>
				</div>
			{/if}
		{:else if photos.shape}
			<canvas bind:this={canvas} {@attach start}>
				{m.fit_photo_seen({ names: seen.map(({ piece }) => piece.name).join(', ') })}
			</canvas>
			<p class="rough">{m.fit_3d_rough()}</p>
		{/if}
	</div>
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

	.stage:focus {
		outline: none;
	}

	.stage.marking {
		cursor: crosshair;
	}

	.stage > img,
	canvas,
	svg {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
	}

	canvas,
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
		width: 2.75rem;
		height: 2.75rem;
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
