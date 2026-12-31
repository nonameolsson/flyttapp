<script lang="ts">
	// What was marked, written and photographed at a viewing, each with its check: on the home's
	// page, and above the rating while the viewing is still on.
	import { textLanguage } from '#lib/listings/language.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { itemLabel, markLabel, type ViewingItem } from '#lib/viewing.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';

	let {
		items,
		photos,
		language,
		onopen
	}: {
		items: ViewingItem[];
		photos: GridPhoto[];
		language: 'sv' | 'en';
		/** Shows a photo at full size. */
		onopen: (id: string, opener: HTMLElement) => void;
	} = $props();

	/** What was marked or answered, then checks that only have a photo. */
	let rows = $derived.by(() => {
		const noted = items.map(({ item, text, own, mark, answer, absent }) => ({
			item,
			text,
			own,
			mark,
			answer,
			absent
		}));
		for (const { item } of photos)
			if (item && !noted.some((row) => row.item === item)) {
				const text = itemLabel(item);
				noted.push({ item, text, own: text === item, mark: null, answer: '', absent: false });
			}
		return noted;
	});
	let ofHome = $derived(photos.filter((photo) => !photo.item));
</script>

<dl>
	{#each rows as row (row.item)}
		{@const own = photos.filter((photo) => photo.item === row.item)}
		<div>
			<dt lang={row.own ? textLanguage(row.text, language) : undefined}>{row.text}</dt>
			<dd>
				{#if row.mark}<strong>{markLabel[row.mark]()}</strong>
				{:else if row.absent}<strong>{m.viewing_absent()}</strong>{/if}
				{#if row.answer}<span class="answer">{row.answer}</span>{/if}
				{#if own.length > 0}
					<PhotoGrid photos={own} all={photos} layout="strip" {onopen} />
				{/if}
			</dd>
		</div>
	{/each}
</dl>
{#if ofHome.length > 0}
	<div class="photos"><PhotoGrid photos={ofHome} all={photos} {onopen} /></div>
{/if}

<style>
	dl {
		margin: 0;
	}

	dl div {
		padding-block: 0.4rem;
		border-bottom: 1px solid var(--color-border);
	}

	dt {
		font-size: 0.875rem;
		color: var(--color-muted);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.photos {
		padding-block: 0.6rem;
	}

	.answer {
		display: block;
		white-space: pre-line;
	}
</style>
