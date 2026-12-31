<script lang="ts">
	/** The photos on one home's shared page: the first ones, and all at full size. */
	import { SvelteSet } from 'svelte/reactivity';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import PhotoViewer from '#lib/listings/PhotoViewer.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Language } from '#lib/supabase/database.types.ts';

	let {
		photos,
		label,
		open,
		name,
		locale,
		first = false,
		gone = false
	}: {
		/** Each photo at full size, and small for the page when it has a small one. */
		photos: { src: string; small?: string }[];
		label: string;
		/** What a photo's button says. */
		open: (at: { n: number; count: number }, options: { locale: Language }) => string;
		/** The home. */
		name: string;
		/** The page's language. */
		locale: Language;
		/** The photos the page opens on, the first of them large. */
		first?: boolean;
		gone?: boolean;
	} = $props();

	let viewer: { open: (at: number) => void } | undefined = $state();
	let grid = $state<HTMLUListElement>();
	let allButton = $state<HTMLButtonElement>();

	/** So many that what comes after is still near. */
	const SHOWN = $derived(first ? 5 : 6);
	/** Photos that have been taken away since. */
	const missing = new SvelteSet<string>();
	let there = $derived(photos.filter(({ src }) => !missing.has(src)));
	const small = (index: number) => grid?.querySelectorAll('img')[index];
</script>

{#if there.length > 0}
	<ul class="photos" class:first class:gone aria-label={label} bind:this={grid}>
		{#each there.slice(0, SHOWN) as photo, i (photo.src)}
			<li>
				<button
					type="button"
					aria-label={open({ n: i + 1, count: there.length }, { locale })}
					onclick={() => viewer?.open(i)}
				>
					<ListingPhoto
						src={photo.small ?? photo.src}
						first={first && i === 0}
						class="photo"
						onfailed={() => missing.add(photo.src)}
					/>
				</button>
			</li>
		{/each}
	</ul>
	{#if there.length > SHOWN}
		<button
			type="button"
			class="secondary all"
			bind:this={allButton}
			onclick={() => viewer?.open(SHOWN)}
		>
			{m.shared_home_photos_all({ count: there.length }, { locale })}
		</button>
	{/if}
	<!-- Its buttons are in the reader's language, not the page's. -->
	<div lang={getLocale()}>
		<PhotoViewer
			bind:this={viewer}
			images={there.map(({ src }) => src)}
			ids={there.map(({ src }) => src)}
			title={name}
			{small}
			onclose={(index: number) => (small(index)?.closest('button') ?? allButton)?.focus()}
		/>
	</div>
{/if}

<style>
	.photos {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8rem), 1fr));
		gap: 0.35rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.photos li {
		margin: 0;
	}

	/* The first photo large, the others two by two under it. */
	.first {
		grid-template-columns: 1fr 1fr;
	}

	.first li:first-child {
		grid-column: 1 / -1;
	}

	/* An odd one at the end is not left beside a gap. */
	.first li:last-child:nth-child(even) {
		grid-column: 1 / -1;
	}

	.photos button {
		display: block;
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		overflow: hidden;
	}

	.photos :global(.photo) {
		display: block;
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: cover;
	}

	.gone :global(.photo) {
		filter: grayscale(1);
	}

	.all {
		width: 100%;
		min-height: 2.75rem;
		margin-top: 0.75rem;
	}
</style>
