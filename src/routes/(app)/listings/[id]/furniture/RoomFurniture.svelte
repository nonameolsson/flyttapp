<script lang="ts">
	import { onMount } from 'svelte';
	import {
		DirectionalLight,
		Group,
		HemisphereLight,
		Mesh,
		PerspectiveCamera,
		PlaneGeometry,
		Raycaster,
		Scene,
		ShadowMaterial,
		Vector2,
		WebGLRenderer,
		type MeshLambertMaterial,
		type Object3D
	} from 'three';
	import { fovOf, wallOf } from '#lib/photo-camera.ts';
	import { paint, pieceGroup } from '#lib/plan-scene.ts';
	import type { RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * The furniture that `RoomPhoto.svelte` lays over a photo of a room (spec 7.21). By itself, as
	 * three.js is only needed once the furniture is shown.
	 */
	let {
		photos,
		chosen = $bindable(),
		width,
		height
	}: {
		photos: RoomPhotos;
		chosen: string | null;
		/** The photo's size on the screen. */
		width: number;
		height: number;
	} = $props();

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
		if (!paints || !canvas || !fit || !shape || !ground || !side || lost || !width || !height)
			return;
		furniture.clear();
		for (const { piece, x, z, turn, arm } of standing) {
			const group = pieceGroup(
				piece,
				piece.id === chosen ? paints.chosen : paints.piece,
				undefined,
				arm
			);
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

	/** The piece under the finger is chosen, and one tap beside them all lets go of it. */
	const ray = new Raycaster();
	function choose(event: MouseEvent) {
		if (!canvas) return;
		const box = canvas.getBoundingClientRect();
		const at = new Vector2(
			((event.clientX - box.left) / box.width) * 2 - 1,
			1 - ((event.clientY - box.top) / box.height) * 2
		);
		ray.setFromCamera(at, camera);
		const [hit] = ray.intersectObjects(furniture.children);
		let node: Object3D | null = hit?.object ?? null;
		while (node && node.parent !== furniture) node = node.parent;
		const id = (node?.userData as { id?: string } | undefined)?.id ?? null;
		chosen = id === chosen ? null : id;
	}
</script>

<!-- The names of the pieces, under the photo, are the same choice for the keyboard. -->
<canvas bind:this={canvas} aria-hidden="true" onclick={choose} {@attach start}></canvas>

<style>
	canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
