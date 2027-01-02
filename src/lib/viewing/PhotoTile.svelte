<script lang="ts">
	// One of the household's photos from a viewing (spec 7.15), small and one
	// tap from full size.
	import { m } from '#lib/paraglide/messages.js';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import { photoLanguage } from '#lib/viewing/language.ts';

	let {
		photo,
		label,
		onopen
	}: {
		photo: GridPhoto;
		label: string;
		onopen: (id: string, opener: HTMLElement) => void;
	} = $props();
	const language = photoLanguage();

	/** Without a picture, until there is a connection again. */
	let missing = $state(false);

	function tryAgain() {
		if (document.visibilityState === 'visible') missing = false;
	}
</script>

<svelte:window ononline={tryAgain} />
<svelte:document onvisibilitychange={tryAgain} />

<button
	type="button"
	class:missing
	data-photo={photo.id}
	aria-label={missing ? `${label}. ${m.viewing_photo_tile_failed({}, language())}` : label}
	onclick={(event) => onopen(photo.id, event.currentTarget)}
>
	{#if missing}
		<span>{m.viewing_photo_tile_failed({}, language())}</span>
	{:else}
		<img
			src={photo.small}
			alt=""
			loading="lazy"
			decoding="async"
			onerror={() => (missing = true)}
		/>
	{/if}
</button>
{#if photo.badge}<span class="badge muted" aria-hidden="true">{photo.badge}</span>{/if}

<style>
	button {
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
	.missing {
		display: grid;
		place-items: center;
		/* With large text it grows, so that no line is cut. */
		min-height: auto;
		overflow: visible;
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
</style>
