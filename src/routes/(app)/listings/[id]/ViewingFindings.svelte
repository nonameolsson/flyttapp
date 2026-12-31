<script lang="ts">
	// What the household marked and wrote during the viewing (spec 7.15): the
	// words and the photos, each with its check. The row around it counts them.
	import { textLanguage } from '#lib/listings/language.ts';
	import { itemLabel, markLabel, type ViewingItem } from '#lib/viewing.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import PhotoGrid from '#lib/viewing/PhotoGrid.svelte';
	import PhotoStage from '#lib/viewing/PhotoStage.svelte';
	import UnsentPhotos from '#lib/viewing/UnsentPhotos.svelte';

	let {
		listingId,
		userId,
		items,
		photos,
		title,
		language,
		onunsent
	}: {
		listingId: string;
		userId: string;
		items: ViewingItem[];
		photos: GridPhoto[];
		/** The home's name, for the photos at full size. */
		title: string;
		language: 'sv' | 'en';
		/** Photos from the viewing are still on this phone. */
		onunsent?: () => void;
	} = $props();

	let stage = $state<{ open: (id: string, opener: HTMLElement) => void }>();
	const openPhoto = (id: string, opener: HTMLElement) => stage?.open(id, opener);

	/** What was marked or answered, then checks that only have a photo. */
	let rows = $derived.by(() => {
		const noted = items.map(({ item, text, own, mark, answer }) => ({
			item,
			text,
			own,
			mark,
			answer
		}));
		for (const { item } of photos)
			if (item && !noted.some((row) => row.item === item)) {
				const text = itemLabel(item);
				noted.push({ item, text, own: text === item, mark: null, answer: '' });
			}
		return noted;
	});
	let ofHome = $derived(photos.filter((photo) => !photo.item));
</script>

<div class="findings">
	{#if items.length + photos.length > 0}
		<dl>
			{#each rows as row (row.item)}
				{@const own = photos.filter((photo) => photo.item === row.item)}
				<div>
					<dt lang={row.own ? textLanguage(row.text, language) : undefined}>{row.text}</dt>
					<dd>
						{#if row.mark}<strong>{markLabel[row.mark]()}</strong>{/if}
						{#if row.answer}<span class="answer">{row.answer}</span>{/if}
						{#if own.length > 0}
							<PhotoGrid photos={own} all={photos} layout="strip" onopen={openPhoto} />
						{/if}
					</dd>
				</div>
			{/each}
		</dl>
		{#if ofHome.length > 0}
			<div class="photos"><PhotoGrid photos={ofHome} all={photos} onopen={openPhoto} /></div>
		{/if}
		<PhotoStage bind:this={stage} {photos} {title} />
	{/if}
	<UnsentPhotos {listingId} {userId} shown={photos} onleft={onunsent} />
</div>

<style>
	.findings:has(p, dl) {
		margin-bottom: 0.9rem;
	}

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
