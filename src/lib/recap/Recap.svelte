<script lang="ts">
	// The recap of a move (issue #436, spec 7.19): the page behind the link, and its preview.
	import { momentSays, numbersSay, recapOf } from '#lib/move-recap.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Language, RecapNumbers, RecapPhoto } from '#lib/supabase/database.types.ts';
	import { setPhotoLanguage } from '#lib/viewing/language.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import PhotoTile from '#lib/viewing/PhotoTile.svelte';

	let {
		photos,
		coverId,
		numbers,
		greeting,
		locale,
		title,
		url
	}: {
		photos: readonly RecapPhoto[];
		coverId: string | null;
		numbers: RecapNumbers | null;
		greeting: string;
		locale: Language;
		title: string;
		/** Where a photo is, at full size. */
		url: (id: string) => string;
	} = $props();
	setPhotoLanguage(() => locale);

	const options = $derived({ locale });
	const recap = $derived(recapOf(photos, coverId, numbers));
	const figures = $derived(numbersSay(numbers, locale));
	const manyDays = $derived(recap.days.filter(({ day }) => day !== null).length > 1);

	const tile = (photo: RecapPhoto, day: number | null): GridPhoto => ({
		id: photo.id,
		item: null,
		src: url(photo.id),
		small: `${url(photo.id)}?size=small`,
		caption:
			photo.time === null
				? m.recap_photo({}, options)
				: manyDays && day !== null
					? m.recap_photo_day({ n: day, time: photo.time }, options)
					: m.recap_photo_at({ time: photo.time }, options)
	});
	/** Every photo, in the order they are paged through. */
	const all = $derived([
		...(recap.cover ? [tile(recap.cover, null)] : []),
		...recap.days.flatMap(({ day, items }) =>
			items.flatMap((item) => (item.kind === 'photos' ? item.photos.map((p) => tile(p, day)) : []))
		)
	]);
	const byId = $derived(new Map(all.map((photo, i) => [photo.id, { photo, n: i + 1 }])));

	let page = $state<HTMLElement>();
	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
</script>

{#snippet picture(id: string, wide: boolean)}
	{@const { photo, n } = byId.get(id)!}
	<PhotoTile
		photo={wide ? { ...photo, small: photo.src } : photo}
		label={m.viewing_photo_open({ n, total: all.length, caption: photo.caption }, options)}
		onopen={(what: string, opener: HTMLElement) => stage?.open(what, opener)}
	/>
{/snippet}

<div bind:this={page}>
	{#if recap.cover}
		<div class="cover wide">{@render picture(recap.cover.id, true)}</div>
	{/if}
	{#if greeting}<p class="greeting">{greeting}</p>{/if}
	{#if figures.length > 0}
		<ul class="numbers" aria-label={m.recap_numbers({}, options)}>
			{#each figures as { figure, what } (what)}
				<li><span class="figure">{figure}</span> <span>{what}</span></li>
			{/each}
		</ul>
	{/if}
	{#if !recap.cover}<p>{m.recap_empty({}, options)}</p>{/if}

	{#each recap.days as { day, items }, i (i)}
		<section>
			{#if day === null && recap.days.length > 1}
				<h2>{m.recap_more({}, options)}</h2>
			{:else if day !== null && manyDays}
				<h2>{m.recap_day({ n: day }, options)}</h2>
			{/if}
			{#each items as item, j (j)}
				{#if item.kind === 'moment'}
					<p class="moment">
						<span class="time">{item.time}</span>
						{momentSays(item.moment, locale)}
					</p>
				{:else}
					<ul class="photos">
						{#each item.photos as photo, k (photo.id)}
							{@const wide = k === 0 && item.photos.length % 2 === 1}
							<li class:wide>{@render picture(photo.id, wide)}</li>
						{/each}
					</ul>
				{/if}
			{/each}
		</section>
	{/each}
</div>

<PhotoStage bind:this={stage} photos={all} {title} within={page} />

<style>
	.cover,
	.numbers,
	.photos,
	.greeting {
		margin: 0 0 1rem;
	}

	.greeting {
		max-width: 40rem;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		position: relative;
		margin: 0;
	}

	.numbers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.75rem;
		padding-block: 0.75rem;
		border-block: 1px solid var(--color-keyline);
	}

	.numbers li {
		display: grid;
	}

	.figure {
		font: 700 1.9rem/1.05 var(--font-carbon);
		color: var(--color-carbon);
	}

	.photos {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.4rem;
	}

	/* An odd one out is the large one, so that no row ends in a gap. */
	.photos .wide {
		grid-column: 1 / -1;
	}

	.wide :global(button[data-photo]) {
		aspect-ratio: 4 / 3;
	}

	.moment {
		display: flex;
		flex-wrap: wrap;
		gap: 0.1rem 0.75rem;
		align-items: baseline;
		margin: 1.25rem 0;
		font-weight: 700;
	}

	.time {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}
</style>
