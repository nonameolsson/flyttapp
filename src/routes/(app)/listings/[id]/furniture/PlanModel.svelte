<script lang="ts">
	import { onMount } from 'svelte';
	import {
		BoxGeometry,
		Color,
		DirectionalLight,
		Group,
		HemisphereLight,
		Mesh,
		MeshLambertMaterial,
		PerspectiveCamera,
		Raycaster,
		Scene,
		Vector2,
		Vector3,
		WebGLRenderer
	} from 'three';
	import type { Furniture, Place, Point, Room } from '#lib/furniture.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		distanceTo,
		eyeIn,
		firstHeading,
		homeModel,
		inRoom,
		partsOf,
		standsAt
	} from '#lib/plan-model.ts';

	/**
	 * The home in 3D with the household's furniture (spec 7.21), from above or from inside a
	 * room. The only place three.js is imported, and it is loaded once a member asks for it.
	 * The furniture is chosen by buttons laid over the picture, as on the drawing.
	 */
	let {
		rooms,
		doors,
		drawingCm,
		ratio,
		pieces,
		selected = $bindable()
	}: {
		rooms: Room[];
		doors: Point[];
		drawingCm: number;
		ratio: number;
		pieces: { piece: Furniture; place: Place }[];
		selected: string | null;
	} = $props();

	/** Walls seen from above are cut low, so that they do not hide the rooms. */
	const CUT_M = 1.1;
	const WALL_M = 2.4;
	const RAIL_M = 1;
	const DOOR_M = 2;
	const PITCH = 0.95;
	const FOV = { above: 40, inside: 68 };
	const ZOOM = { min: 0.4, max: 1.4, step: 1.25 };
	const TURN = Math.PI / 6;

	/** Which room the member stands in; null from above. */
	let where = $state<number | null>(null);
	/** Which way is looked, 0 is up on the drawing. */
	let heading = $state(-0.3);
	let zoom = $state(1);
	let width = $state(0);
	let height = $state(0);
	let canvas = $state<HTMLCanvasElement>();
	let failed = $state(false);
	/** A phone may take the picture back while the app is away; it is then drawn again. */
	let lost = $state(false);

	const home = $derived(homeModel(rooms, doors, drawingCm, ratio));
	const inside = $derived(where === null ? null : (home?.floors[where] ?? null));

	type Mark = { left: number; top: number; near: number };
	/** Where the names and the buttons are on the picture, as it was last drawn. */
	let marks = $state<{ rooms: (Mark | null)[]; pieces: Record<string, Mark> }>({
		rooms: [],
		pieces: {}
	});

	const UNIT = new BoxGeometry(1, 1, 1);
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV.above, 1, 0.05, 200);
	const building = new Group();
	const furniture = new Group();
	const sun = new DirectionalLight(0xffffff, 2);
	scene.add(building, furniture, sun, sun.target, new HemisphereLight(0xffffff, 0xb8aa98, 2.3));
	let renderer: WebGLRenderer | undefined;
	/** The shadows are drawn again only when something that throws one has changed. */
	const reshade = () => {
		if (renderer) renderer.shadowMap.needsUpdate = true;
	};

	/** The colours are the same in every scheme, like the drawing's. */
	const paint = (token: string) =>
		new MeshLambertMaterial({
			color: new Color(getComputedStyle(document.documentElement).getPropertyValue(token).trim())
		});
	let paints: Record<
		'floor' | 'outside' | 'wall' | 'top' | 'piece' | 'chosen',
		MeshLambertMaterial
	>;

	function box(
		at: { x: number; up: number; z: number },
		size: { width: number; height: number; depth: number },
		material: MeshLambertMaterial | MeshLambertMaterial[]
	) {
		const mesh = new Mesh(UNIT, material);
		mesh.scale.set(size.width, size.height, size.depth);
		mesh.position.set(at.x, at.up + size.height / 2, at.z);
		mesh.castShadow = mesh.receiveShadow = true;
		return mesh;
	}
	type Ground = { x1: number; z1: number; x2: number; z2: number };
	const standing = (
		{ x1, x2, z1, z2 }: Ground,
		up: number,
		high: number,
		material: MeshLambertMaterial | MeshLambertMaterial[]
	) =>
		box(
			{ x: (x1 + x2) / 2, up, z: (z1 + z2) / 2 },
			{ width: x2 - x1, height: high, depth: z2 - z1 },
			material
		);

	function ground(area: Ground, material: MeshLambertMaterial) {
		const mesh = standing(area, -0.1, 0.1, material);
		// Its sides would draw lines where two floors meet.
		mesh.castShadow = false;
		return mesh;
	}

	function build() {
		building.clear();
		reshade();
		if (!home) return;
		const { floor, outside, wall, top } = paints;
		// The cut through a wall is dark, as walls are on the drawing.
		const cut = [wall, wall, inside ? wall : top, wall, wall, wall];
		for (const area of home.floors) {
			building.add(ground(area, area.outside ? outside : floor));
		}
		for (const { rail, ...area } of home.walls) {
			const high = rail ? RAIL_M : inside ? WALL_M : CUT_M;
			building.add(standing(area, -0.1, high + 0.1, cut));
		}
		for (const door of home.doors) {
			building.add(ground(door, floor));
			if (inside) building.add(standing(door, DOOR_M, WALL_M - DOOR_M, cut));
		}
		const { x1, x2, z1, z2 } = home.bounds;
		const [x, z, reach] = [(x1 + x2) / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, z2 - z1) / 2 + 1];
		sun.target.position.set(x, 0, z);
		sun.position.set(x - reach * 0.6, reach * 2, z + reach * 0.5);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.normalBias = 0.03;
		Object.assign(sun.shadow.camera, {
			left: -reach,
			right: reach,
			top: reach,
			bottom: -reach,
			near: 0.1,
			far: reach * 4
		});
		sun.shadow.camera.updateProjectionMatrix();
	}

	function furnish() {
		furniture.clear();
		reshade();
		for (const { piece, place } of pieces) {
			const group = new Group();
			const { x, z } = standsAt(place, drawingCm, ratio);
			group.position.set(x, 0, z);
			group.rotation.y = (-place.turn * Math.PI) / 180;
			group.userData = { id: piece.id, width: piece.width_cm / 100, depth: piece.depth_cm / 100 };
			for (const part of partsOf(piece)) {
				group.add(box(part, part, selected === piece.id ? paints.chosen : paints.piece));
			}
			furniture.add(group);
		}
	}

	function aim() {
		if (!home) return;
		const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
		camera.aspect = width / height;
		camera.fov = inside ? FOV.inside : FOV.above;
		if (inside) {
			const eye = eyeIn(inside, heading);
			camera.position.set(eye.x, eye.y, eye.z);
			camera.lookAt(eye.x + dx, eye.y - 0.22, eye.z + dz);
		} else {
			const { x1, x2, z1, z2 } = home.bounds;
			const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
			const far = distanceTo(home.bounds, FOV.above, camera.aspect) * zoom;
			const flat = Math.cos(PITCH) * far;
			camera.position.set(x - dx * flat, Math.sin(PITCH) * far, z - dz * flat);
			camera.lookAt(x, 0, z);
		}
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		// A piece that the member would stand inside is left out while they do.
		for (const group of furniture.children) {
			const { width: w, depth: d } = group.userData as { width: number; depth: number };
			group.updateMatrixWorld();
			const eye = group.worldToLocal(camera.position.clone());
			const visible = !inside || Math.abs(eye.x) > w / 2 + 0.15 || Math.abs(eye.z) > d / 2 + 0.15;
			if (visible !== group.visible) reshade();
			group.visible = visible;
		}
	}

	const point = new Vector3();
	function markAt(x: number, y: number, z: number): Mark | null {
		const near = point.set(x, y, z).distanceTo(camera.position);
		point.project(camera);
		if (point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return null;
		return { left: (point.x + 1) * 50, top: (1 - point.y) * 50, near };
	}

	function mark() {
		if (!home) return;
		const shown: Record<string, Mark> = {};
		for (const { piece, place } of pieces) {
			if (!isHere({ place })) continue;
			const { x, z } = standsAt(place, drawingCm, ratio);
			const at = markAt(x, 0.4, z);
			if (at) shown[piece.id] = at;
		}
		marks = {
			pieces: shown,
			rooms: home.floors.map((area) => {
				if (where !== null) return null;
				const at = markAt((area.x1 + area.x2) / 2, 0, (area.z1 + area.z2) / 2);
				// Only where the name has space on its own floor.
				const share = (Math.min(area.x2 - area.x1, area.z2 - area.z1) * height) / (at?.near ?? 1);
				return at && share > area.name.length * 4 ? at : null;
			})
		};
	}

	onMount(() => {
		try {
			renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
		} catch {
			// No 3D on this device or in this browser.
			failed = true;
			return;
		}
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.autoUpdate = false;
		canvas?.addEventListener('webglcontextlost', () => (lost = true));
		canvas?.addEventListener('webglcontextrestored', () => {
			lost = false;
			reshade();
		});
		paints = {
			floor: paint('--color-model-floor'),
			outside: paint('--color-model-outside'),
			wall: paint('--color-model-wall'),
			top: paint('--color-model-cut'),
			piece: paint('--color-model-piece'),
			chosen: paint('--color-light')
		};
		ready = true;
		return () => {
			for (const material of Object.values(paints)) material.dispose();
			UNIT.dispose();
			sun.dispose();
			renderer?.dispose();
		};
	});
	let ready = $state(false);

	// Drawn only when something has changed, never on its own.
	$effect(() => {
		if (ready) build();
	});
	$effect(() => {
		if (ready) furnish();
	});
	$effect(() => {
		if (!ready || !width || !height) return;
		renderer?.setPixelRatio(Math.min(devicePixelRatio, 2));
		renderer?.setSize(width, height, false);
	});
	$effect(() => {
		if (!ready || lost || !width || !height) return;
		// Read here, as they are drawn in the next frame.
		void [home, inside, pieces, selected, heading, zoom, where];
		const frame = requestAnimationFrame(() => {
			aim();
			renderer?.render(scene, camera);
			mark();
		});
		return () => cancelAnimationFrame(frame);
	});

	function go(to: number | null) {
		where = to;
		const area = to === null ? null : home?.floors[to];
		heading = area ? firstHeading(area) : -0.3;
	}
	/** Whether a piece can be chosen from where the member is. */
	const isHere = ({ place }: { place: Place }) =>
		where === null || (!!rooms[where] && inRoom(place, rooms[where], rooms));
	/** What is chosen is always in view: going to another room lets go of it. */
	function visit(to: number | null) {
		go(to);
		const chosen = pieces.find(({ piece }) => piece.id === selected);
		if (chosen && !isHere(chosen)) selected = null;
	}
	// One chosen elsewhere on the page, as when it has just been put out, is seen from above.
	$effect(() => {
		const chosen = pieces.find(({ piece }) => piece.id === selected);
		if (chosen && !isHere(chosen)) go(null);
	});

	const idOf = (group?: { userData: object } | null) =>
		(group?.userData as { id?: string } | undefined)?.id;
	const ray = new Raycaster();
	/** The piece whose shape is under the finger, as their buttons cover each other when close. */
	function pieceAt({ clientX, clientY }: MouseEvent): string | undefined {
		if (!canvas) return;
		const { left, top } = canvas.getBoundingClientRect();
		const [x, y] = [((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2];
		ray.setFromCamera(new Vector2(x, y), camera);
		const here = new Set(pieces.filter(isHere).map(({ piece }) => piece.id));
		const groups = furniture.children.filter(
			(group) => group.visible && here.has(idOf(group) ?? '')
		);
		return idOf(ray.intersectObjects(groups)[0]?.object.parent);
	}
	function choose(event: MouseEvent & { currentTarget: HTMLElement }) {
		if (event.detail > 0 && dragged) return;
		const button = (event.target as Element).closest<HTMLElement>('.piece');
		// A press from the keyboard has no place, only its button.
		selected = (event.detail > 0 && pieceAt(event)) || button?.dataset.piece || null;
	}

	/** Sideways turns the home, or the head inside a room; up and down scrolls the page. */
	let dragged = false;
	let stopTurning: (() => void) | undefined;
	function turnBy(event: PointerEvent & { currentTarget: HTMLElement }) {
		dragged = false;
		if (event.button !== 0 || !event.isPrimary) return;
		const node = event.currentTarget;
		const [x0, from, pace] = [event.clientX, heading, inside ? 0.005 : 0.008];
		const onpointermove = (now: PointerEvent) => {
			if (now.pointerId !== event.pointerId) return;
			// A tap that trembles is still a tap.
			if (!dragged && Math.abs(now.clientX - x0) < 6) return;
			if (!dragged) node.setPointerCapture(event.pointerId);
			dragged = true;
			heading = from - (now.clientX - x0) * pace;
		};
		const end = () => {
			node.removeEventListener('pointermove', onpointermove);
			node.removeEventListener('pointerup', end);
			node.removeEventListener('pointercancel', end);
		};
		stopTurning = end;
		node.addEventListener('pointermove', onpointermove);
		node.addEventListener('pointerup', end);
		node.addEventListener('pointercancel', end);
	}
	const zoomTo = (to: number) => (zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, to)));

	/** Two fingers zoom, from above. By touch events, as only they can keep the page still. */
	function pinch(node: HTMLElement) {
		let from: { apart: number; zoom: number } | null = null;
		const apart = ([a, b]: TouchList) =>
			Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
		const start = (event: TouchEvent) => {
			if (event.touches.length !== 2) return;
			stopTurning?.();
			dragged = true;
			from = { apart: apart(event.touches), zoom };
			if (event.cancelable) event.preventDefault();
		};
		const move = (event: TouchEvent) => {
			if (!from || event.touches.length !== 2) return;
			if (event.cancelable) event.preventDefault();
			if (!inside) zoomTo((from.zoom * from.apart) / apart(event.touches));
		};
		const end = () => (from = null);
		node.addEventListener('touchstart', start, { passive: false });
		node.addEventListener('touchmove', move, { passive: false });
		node.addEventListener('touchend', end);
		node.addEventListener('touchcancel', end);
		return () => {
			node.removeEventListener('touchstart', start);
			node.removeEventListener('touchmove', move);
			node.removeEventListener('touchend', end);
			node.removeEventListener('touchcancel', end);
		};
	}
</script>

{#if failed}
	<p class="failed" role="status">{m.fit_3d_unsupported()}</p>
{:else}
	<!-- The buttons under the picture do the same as a drag. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="stage"
		bind:clientWidth={width}
		bind:clientHeight={height}
		onpointerdown={turnBy}
		onclick={choose}
		{@attach pinch}
		onkeydown={(event) => {
			if (event.key === 'Escape') selected = null;
		}}
	>
		<canvas bind:this={canvas}>
			{m.fit_3d_label()}
		</canvas>
		{#each rooms as room, i (i)}
			{@const at = marks.rooms[i]}
			{#if at && !lost}
				<span class="room" aria-hidden="true" style:left="{at.left}%" style:top="{at.top}%">
					{room.name}
				</span>
			{/if}
		{/each}
		{#each pieces as { piece } (piece.id)}
			{@const at = marks.pieces[piece.id]}
			{#if at}
				<button
					type="button"
					class="piece"
					class:selected={selected === piece.id}
					data-piece={piece.id}
					style:left="{at.left}%"
					style:top="{at.top}%"
					style:z-index={selected === piece.id ? 200 : Math.max(1, 100 - Math.round(at.near * 3))}
					aria-label={m.fit_piece_label({
						name: piece.name,
						width: piece.width_cm,
						depth: piece.depth_cm
					})}
					aria-pressed={selected === piece.id}
				>
					<span>{piece.name}</span>
				</button>
			{/if}
		{/each}
		<p class="lost" class:shown={lost} role="status">{lost ? m.fit_3d_lost() : ''}</p>
	</div>
	<div class="ways" role="group" aria-label={m.fit_3d_view()}>
		{#each [{ by: -TURN, label: m.fit_3d_left() }, { by: TURN, label: m.fit_3d_right() }] as { by, label } (by)}
			<button
				type="button"
				class="secondary way"
				aria-label={label}
				onclick={() => (heading += by)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true" class:mirrored={by > 0}>
					<path d="M5 5v5h5M5.5 10a7.5 7.5 0 1 1-1 5" />
				</svg>
			</button>
		{/each}
		{#if where === null}
			<button
				type="button"
				class="secondary way"
				aria-label={m.fit_3d_closer()}
				aria-disabled={zoom <= ZOOM.min || undefined}
				onclick={() => zoomTo(zoom / ZOOM.step)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
			</button>
			<button
				type="button"
				class="secondary way"
				aria-label={m.fit_3d_further()}
				aria-disabled={zoom >= ZOOM.max || undefined}
				onclick={() => zoomTo(zoom * ZOOM.step)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
			</button>
		{/if}
	</div>
	<label class="from">
		{m.fit_3d_from()}
		<select
			value={where === null ? '' : String(where)}
			onchange={(event) => {
				const { value } = event.currentTarget;
				visit(value === '' ? null : Number(value));
			}}
		>
			<option value="">{m.fit_3d_above()}</option>
			{#each rooms as room, i (i)}
				<option value={String(i)}>{m.fit_3d_in({ room: room.name })}</option>
			{/each}
		</select>
	</label>
	<p class="muted small">{m.fit_3d_note()}</p>
{/if}

<style>
	.from {
		max-width: 20rem;
	}

	.failed {
		padding: 0.75rem;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius);
	}

	.stage {
		position: relative;
		overflow: hidden;
		height: var(--high);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-drawing);
		/* Up and down is left to the page. */
		touch-action: pan-y;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
		cursor: grab;
	}

	.stage:active {
		cursor: grabbing;
	}

	canvas {
		display: block;
		width: 100%;
		height: 100%;
	}

	.lost {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		margin: 0;
		padding: 1rem;
		color: var(--color-drawing-room-text);
		text-align: center;
		pointer-events: none;
	}

	/* Over the furniture's buttons too. */
	.lost.shown {
		z-index: 300;
		background: var(--color-drawing);
		pointer-events: auto;
	}

	.room,
	.piece span {
		padding: 1px 4px;
		font-size: 0.75rem;
		line-height: 1.2;
		white-space: nowrap;
	}

	.room {
		position: absolute;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	/* As large as a thumb, on the piece itself; its name shows once it is chosen or in focus. */
	.piece {
		position: absolute;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		transform: translate(-50%, -50%);
		touch-action: pan-y;
		cursor: pointer;
	}

	.piece span {
		border-radius: var(--radius);
		background: var(--color-shell);
		color: var(--color-shell-text);
		letter-spacing: 0.02em;
		text-transform: none;
		opacity: 0;
		pointer-events: none;
	}

	.piece:is(.selected, :hover, :focus-visible) span {
		opacity: 1;
	}

	.piece:focus-visible {
		outline: 3px solid var(--color-drawing-room);
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.way {
		display: grid;
		place-items: center;
		width: 2.75rem;
		padding: 0;
		touch-action: manipulation;
	}

	/* Not turned off, or the keyboard would lose its place at the last step. */
	.way[aria-disabled='true'] {
		opacity: 0.45;
		cursor: default;
	}

	.way svg {
		width: 1.35rem;
		height: 1.35rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
	}

	.mirrored {
		transform: scaleX(-1);
	}
</style>
