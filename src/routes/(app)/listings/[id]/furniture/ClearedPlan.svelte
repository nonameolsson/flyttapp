<script lang="ts">
	import type { Room } from '#lib/furniture.ts';
	import { coverDrawn, withinRoom, type Pixels } from '#lib/plan-clear.ts';

	/**
	 * Lies over the drawing and hides the furniture that is drawn on it (spec 7.21), in the
	 * floor's own colour. The drawing itself is untouched under it.
	 */
	let {
		src,
		drawn,
		rooms,
		mirrored = false
	}: {
		/** The drawing from the app's own address: a page may not read another site's pictures. */
		src: string;
		drawn: Room[];
		rooms: Room[];
		/** The drawing is shown left to right, which `drawn` and `rooms` are already. */
		mirrored?: boolean;
	} = $props();

	/** Finer than any screen shows it, and well within what an iPhone's canvas may hold. */
	const LONGEST_PX = 2400;

	let pixels = $state.raw<Pixels | null>(null);
	/** The colours could not be read, so the pieces are covered in white. */
	let failed = $state(false);

	async function read(address: string, isTurned: boolean, signal: AbortSignal): Promise<Pixels> {
		const response = await fetch(address, { signal });
		if (!response.ok || response.redirected) throw new Error(`${response.status}`);
		const picture = await createImageBitmap(await response.blob());
		const scale = Math.min(1, LONGEST_PX / Math.max(picture.width, picture.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(picture.width * scale);
		canvas.height = Math.round(picture.height * scale);
		const pen = canvas.getContext('2d', { willReadFrequently: true });
		if (!pen) throw new Error('No canvas');
		// A picture may be see-through, and is shown on white.
		pen.fillStyle = '#fff';
		pen.fillRect(0, 0, canvas.width, canvas.height);
		if (isTurned) pen.setTransform(-1, 0, 0, 1, canvas.width, 0);
		pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
		picture.close();
		return pen.getImageData(0, 0, canvas.width, canvas.height);
	}

	$effect(() => {
		const stop = new AbortController();
		pixels = null;
		failed = false;
		read(src, mirrored, stop.signal).then(
			(read) => {
				if (!stop.signal.aborted) pixels = read;
			},
			() => {
				if (!stop.signal.aborted) failed = true;
			}
		);
		return () => stop.abort();
	});

	const cover = (picture: Pixels) => (canvas: HTMLCanvasElement) => {
		const { width, height } = picture;
		canvas.width = width;
		canvas.height = height;
		const made = new ImageData(width, height);
		made.data.set(coverDrawn(picture, drawn, rooms));
		canvas.getContext('2d')?.putImageData(made, 0, 0);
	};
</script>

{#if pixels}
	<canvas aria-hidden="true" {@attach cover(pixels)}></canvas>
{:else if failed}
	{#each drawn as piece, i (i)}
		{@const { x1, y1, x2, y2 } = withinRoom(piece, rooms)}
		<div
			aria-hidden="true"
			style:left="{x1 * 100}%"
			style:top="{y1 * 100}%"
			style:width="{(x2 - x1) * 100}%"
			style:height="{(y2 - y1) * 100}%"
		></div>
	{/each}
{/if}

<style>
	canvas,
	div {
		position: absolute;
		pointer-events: none;
	}

	canvas {
		inset: 0;
		width: 100%;
		height: 100%;
	}

	div {
		background: var(--color-drawing);
	}
</style>
