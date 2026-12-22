<script lang="ts" module>
	export type GridPhoto = {
		id: string;
		src: string;
		/** The same photo, small enough for a tile. */
		small: string;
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
		onremove,
		onempty
	}: {
		photos: GridPhoto[];
		title: string;
		/** Leave out where photos are only shown. Answers whether it is gone. */
		onremove?: (id: string) => Promise<boolean>;
		/** The last photo went while it was shown: focus needs a new place. */
		onempty?: () => void;
	} = $props();

	let viewer: { open: (at: number) => void } | undefined = $state();
	let grid = $state<HTMLUListElement>();
	let removing = $state(false);
	let failed = $state(false);
	/** The one this member removed: the viewer closes as for any photo that is gone. */
	let removedHere: string | undefined;
	/** The other member removed the photo being looked at. */
	let gone = $state(false);
	/** Tiles without a picture, until there is a connection again. */
	let missing = $state<Record<string, boolean>>({});

	function tryAgain() {
		if (document.visibilityState === 'visible') missing = {};
	}

	function label(photo: GridPhoto, i: number): string {
		const name = m.viewing_photo_open({
			n: i + 1,
			total: photos.length,
			caption: photo.caption
		});
		return missing[photo.id] ? `${name}. ${m.viewing_photo_tile_failed()}` : name;
	}

	function open(at: number) {
		gone = false;
		viewer?.open(at);
	}

	async function remove(photo: GridPhoto) {
		if (removing || !confirm(m.viewing_photo_remove_confirm())) return;
		removing = true;
		failed = false;
		removedHere = photo.id;
		failed = !(await onremove?.(photo.id));
		if (failed) removedHere = undefined;
		removing = false;
	}

	function returnToPhoto(index: number, goneId?: string) {
		failed = false;
		gone = goneId !== undefined && goneId !== removedHere;
		const buttons = grid?.querySelectorAll('button') ?? [];
		if (buttons.length === 0) onempty?.();
		else buttons[Math.min(index, buttons.length - 1)].focus();
	}
</script>

<svelte:window ononline={tryAgain} />
<svelte:document onvisibilitychange={tryAgain} />

<p class="small gone" role="status">{gone ? m.viewing_photo_gone() : ''}</p>
<ul bind:this={grid} hidden={photos.length === 0}>
	{#each photos as photo, i (photo.id)}
		<li>
			<button
				type="button"
				class:missing={missing[photo.id]}
				aria-label={label(photo, i)}
				onclick={() => open(i)}
			>
				{#if missing[photo.id]}
					<span>{m.viewing_photo_tile_failed()}</span>
				{:else}
					<img
						src={photo.small}
						alt=""
						loading="lazy"
						decoding="async"
						onerror={() => (missing[photo.id] = true)}
					/>
				{/if}
			</button>
			{#if photo.unsaved}<span class="badge muted" aria-hidden="true">
					{m.viewing_not_saved()}
				</span>{/if}
		</li>
	{/each}
</ul>

<PhotoViewer
	bind:this={viewer}
	images={photos.map((photo) => photo.src)}
	ids={photos.map((photo) => photo.id)}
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

	ul[hidden] {
		display: none;
	}

	/* Out of the way but still there, so a screen reader hears it fill. */
	.gone:empty {
		position: absolute;
	}

	.gone {
		margin: 0;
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

	/* No picture: the dashed frame of missing data, saying so. */
	li .missing {
		display: grid;
		place-items: center;
		padding: 0.25rem;
		border-style: dashed;
		color: var(--color-muted);
		font-size: 0.8rem;
		letter-spacing: 0.04em;
		text-align: center;
		overflow-wrap: anywhere;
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

	@media (hover: hover) {
		.remove:hover {
			border-color: var(--color-shell-text);
		}
	}

	.remove:active {
		background: color-mix(in srgb, var(--color-shell-text) 18%, var(--color-shell));
	}
</style>
