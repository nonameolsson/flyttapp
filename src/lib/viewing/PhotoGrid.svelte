<script lang="ts" module>
	export type GridPhoto = {
		id: string;
		src: string;
		/** Who took it and when. */
		caption: string;
		/** Still only on this phone. */
		unsaved?: boolean;
	};
</script>

<script lang="ts">
	// The household's own photos from a viewing (issue #193, spec 7.15), small
	// in a grid and one tap from full size. Used on the viewing page, where a
	// photo can be removed, and above the rating.
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let {
		photos,
		title,
		onremove
	}: {
		photos: GridPhoto[];
		title: string;
		/** Leave out where photos are only shown. Answers whether it is gone. */
		onremove?: (id: string) => Promise<boolean>;
	} = $props();

	let viewer: { open: (at: number) => void; close: () => void } | undefined = $state();
	let grid = $state<HTMLUListElement>();
	let removing = $state(false);
	let failed = $state(false);

	async function remove(photo: GridPhoto) {
		if (removing || !confirm(m.viewing_photo_remove_confirm())) return;
		removing = true;
		failed = false;
		const gone = await onremove?.(photo.id);
		removing = false;
		if (gone) viewer?.close();
		else failed = true;
	}

	function returnToPhoto(index: number) {
		failed = false;
		const buttons = grid?.querySelectorAll('button');
		buttons?.[Math.min(index, buttons.length - 1)]?.focus();
	}
</script>

<ul bind:this={grid}>
	{#each photos as photo, i (photo.id)}
		<li>
			<button
				type="button"
				aria-label={m.viewing_photo_open({ n: i + 1, total: photos.length })}
				onclick={() => viewer?.open(i)}
			>
				<img src={photo.src} alt="" loading="lazy" decoding="async" />
			</button>
			{#if photo.unsaved}<span class="badge muted">{m.viewing_not_saved()}</span>{/if}
		</li>
	{/each}
</ul>

<PhotoViewer
	bind:this={viewer}
	images={photos.map((photo) => photo.src)}
	{title}
	onclose={returnToPhoto}
>
	{#snippet context(index: number)}
		{@const photo = photos[index]}
		{#if photo}
			<div class="context">
				<p>{photo.caption}</p>
				{#if onremove}
					<button type="button" class="remove" disabled={removing} onclick={() => remove(photo)}>
						{m.viewing_photo_remove()}
					</button>
				{/if}
				{#if failed}<p class="warning" role="alert">{m.viewing_photo_remove_failed()}</p>{/if}
			</div>
		{/if}
	{/snippet}
</PhotoViewer>

<style>
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6rem, 1fr));
		gap: 0.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		position: relative;
		margin: 0;
		padding: 0;
	}

	li button {
		display: block;
		width: 100%;
		min-height: 0;
		aspect-ratio: 1;
		padding: 0;
		overflow: hidden;
		background: var(--color-bg);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		cursor: pointer;
	}

	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.badge {
		position: absolute;
		inset: auto 0.25rem 0.25rem auto;
		max-width: calc(100% - 0.5rem);
		background: var(--color-surface);
		pointer-events: none;
	}

	.context {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}

	.context p {
		margin: 0;
	}

	.context .warning {
		flex: 1 0 100%;
	}

	.remove {
		min-height: 2.75rem;
		background: var(--color-shell);
		border: 1px solid var(--color-shell-muted);
		color: var(--color-shell-text);
	}
</style>
