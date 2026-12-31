<script lang="ts">
	// Above the rating (spec 7.15): how many of the viewing's photos are still
	// on their way from this phone, so nobody rates by half of them unaware.
	// They are put on the page once they are there.
	import { onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { fresh } from '#lib/optimistic/fresh.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { keptPhotos } from '#lib/viewing/kept-photos.ts';
	import { unsent } from '#lib/viewing/unsent.svelte.ts';

	let {
		listingId,
		userId,
		shown,
		onleft
	}: {
		listingId: string;
		userId: string;
		shown: readonly { id: string }[];
		/** Some are left: whatever this stands in can open, so it is seen. */
		onleft?: () => void;
	} = $props();

	/** Kept since an earlier visit: nothing sends them until the checklist is opened. */
	let kept = $state(0);
	onMount(async () => {
		try {
			kept = (await keptPhotos(userId)).filter((photo) => photo.listingId === listingId).length;
		} catch {
			// The browser keeps nothing.
		}
	});

	let queue = $derived(unsent.queue?.listingId === listingId ? unsent.queue : null);
	let left = $derived(queue ? queue.count : kept);
	let stuck = $derived(queue ? queue.failed || queue.full : true);

	let some = $derived(left > 0);
	$effect(() => {
		if (some) untrack(() => onleft?.());
	});

	/** Those asked for already: one the other member has removed never comes. */
	let asked: readonly string[] = [];
	$effect(() => {
		if (!queue || (queue.count > 0 && !stuck)) return;
		const missing = queue.arrived.filter(
			(id) => !asked.includes(id) && !shown.some((photo) => photo.id === id)
		);
		if (missing.length === 0) return;
		asked = [...asked, ...missing];
		void fresh(() => {});
	});
</script>

<div role="status">
	{#if left > 0 && stuck}
		<p class="warning small">
			{left === 1 ? m.viewing_photo_stuck_one() : m.viewing_photo_stuck({ count: left })}
			<a class="tap" href={resolve('/(app)/listings/[id]/viewing', { id: listingId })}>
				{m.viewing_photo_stuck_open()}
			</a>
		</p>
	{:else if left > 0}
		<p class="small">
			{left === 1 ? m.viewing_photo_arriving_one() : m.viewing_photo_arriving({ count: left })}
		</p>
	{/if}
</div>

<style>
	p {
		margin: 0.5rem 0;
	}
</style>
