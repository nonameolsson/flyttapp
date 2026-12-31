<script lang="ts">
	// What the household marked and wrote during the viewing (spec 7.15): the
	// words and the photos, each with its check. The row around it counts them.
	import type { ViewingItem } from '#lib/viewing.ts';
	import type { GridPhoto } from '#lib/viewing/photo.ts';
	import FindingsList from '#lib/viewing/FindingsList.svelte';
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
</script>

<div class="findings">
	{#if items.length + photos.length > 0}
		<FindingsList {items} {photos} {language} onopen={openPhoto} />
		<PhotoStage bind:this={stage} {photos} {title} />
	{/if}
	<UnsentPhotos {listingId} {userId} shown={photos} onleft={onunsent} />
</div>

<style>
	.findings:has(:global(p, dl)) {
		margin-bottom: 0.9rem;
	}
</style>
