<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { RoomPhotos } from './room-photos.svelte.ts';

	/**
	 * The finished picture over the whole screen (spec 7.21). It fills a phone's screen, so a wide
	 * photo is moved sideways; pages do not zoom in the installed app, but this may.
	 */
	let { photos }: { photos: RoomPhotos } = $props();

	let dialog = $state<HTMLDialogElement>();
	let opened = $state(false);
	let width = $state(0);
	let height = $state(0);

	export function open() {
		opened = true;
		dialog?.showModal();
	}
	/** Begins at the middle of the photo, not at its left edge. */
	function centre(node: HTMLElement) {
		$effect(() => {
			if (width) node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
			if (height) node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
		});
	}
</script>

<dialog
	bind:this={dialog}
	data-zoomable
	aria-label={m.fit_photo_large()}
	onclose={() => (opened = false)}
>
	{#if opened && photos.photo && photos.shape}
		<!-- The arrow keys move a photo that is larger than the screen. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="room" tabindex="0" role="group" aria-label={photos.photo.name} {@attach centre}>
			<div
				class="large"
				style:--shape={photos.shape}
				bind:clientWidth={width}
				bind:clientHeight={height}
			>
				<img src={photos.photo.src} alt="" referrerpolicy="no-referrer" />
				<!-- It has been fetched, as the furniture stands on the photo behind this. -->
				{#await import('./RoomFurniture.svelte') then { default: RoomFurniture }}
					<RoomFurniture {photos} chosen={null} {width} {height} />
				{/await}
			</div>
		</div>
		<p>{m.fit_3d_rough()}</p>
	{/if}
	<button type="button" class="secondary" onclick={() => dialog?.close()}>
		{m.fit_photo_large_close()}
	</button>
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		padding: 0;
		border: 0;
		background: #000;
	}

	.room {
		display: grid;
		width: 100%;
		height: 100%;
		overflow: auto;
		overscroll-behavior: contain;
	}

	/* Covers the screen, whichever way the phone is held. */
	.large {
		position: relative;
		width: max(100vw, 100svh * var(--shape));
		margin: auto;
		aspect-ratio: var(--shape);
	}

	/* A computer's screen has room for all of it. */
	@media (min-width: 64rem) {
		.large {
			width: min(100vw, 100svh * var(--shape));
		}
	}

	img {
		display: block;
		width: 100%;
		height: 100%;
	}

	/* What the page's own picture lets a tap do has no place here. */
	.large :global(canvas) {
		pointer-events: none;
	}

	p,
	button {
		position: fixed;
		background: color-mix(in srgb, var(--color-drawing) 85%, transparent);
		color: var(--color-drawing-room-text);
	}

	p {
		top: calc(env(safe-area-inset-top) + 0.75rem);
		left: calc(env(safe-area-inset-left) + 0.75rem);
		margin: 0;
		padding: 1px 6px;
		font-size: 0.875rem;
	}

	button {
		top: calc(env(safe-area-inset-top) + 0.75rem);
		right: calc(env(safe-area-inset-right) + 0.75rem);
		border-color: transparent;
	}
</style>
