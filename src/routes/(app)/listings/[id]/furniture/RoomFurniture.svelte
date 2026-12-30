<script lang="ts">
	import { onMount } from 'svelte';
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
	import { m } from '#lib/paraglide/messages.js';
	import { fovOf, wallOf } from '#lib/photo-camera.ts';
	import { paint, pieceGroup } from '#lib/plan-scene.ts';
	import type { RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * The furniture that `RoomPhoto.svelte` lays over a photo of a room (spec 7.21). By itself, as
	 * three.js is only needed once the furniture is shown.
	 */
	let {
		photos,
		chosen,
		width,
		height
	}: {
		photos: RoomPhotos;
		chosen: string | null;
		/** The photo's size on the screen. */
		width: number;
		height: number;
	} = $props();

	const seen = $derived(photos.standing.filter(({ shown }) => shown));
	let canvas = $state<HTMLCanvasElement>();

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
		// A phone short of memory takes the picture back, and usually returns it.
		const [gone, returned] = [() => (photos.lost = true), () => (photos.lost = false)];
		node.addEventListener('webglcontextlost', gone);
		node.addEventListener('webglcontextrestored', returned);
		return () => {
			node.removeEventListener('webglcontextlost', gone);
			node.removeEventListener('webglcontextrestored', returned);
			photos.lost = false;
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
		const { fit, shape, lost, standing, ground, side } = photos;
		if (!paints || !canvas || !fit || !shape || !ground || lost || !width || !height) return;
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
</script>

<canvas bind:this={canvas} {@attach start}>
	{m.fit_photo_seen({ names: seen.map(({ piece }) => piece.name).join(', ') })}
</canvas>

<style>
	canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
</style>
