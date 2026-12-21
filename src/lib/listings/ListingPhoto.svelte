<script lang="ts">
	// A listing photo in its small size, for the strip, the feed and compare.
	// When the small rendition cannot be made the saved photo shows instead.
	import { dev } from '$app/env';
	import { thumbnail } from '#lib/listings/images.ts';

	let {
		src,
		first = false,
		class: className
	}: {
		src: string;
		/** The photo a page opens on: fetched at once, before the others. */
		first?: boolean;
		class?: string;
	} = $props();

	/** The address whose small rendition failed. */
	let failed = $state<string>();
	// The dev server has no image service.
	let shown = $derived(dev || failed === src ? src : thumbnail(src));
</script>

<img
	src={shown}
	alt=""
	class={className}
	loading={first ? 'eager' : 'lazy'}
	fetchpriority={first ? 'high' : undefined}
	decoding="async"
	referrerpolicy="no-referrer"
	onerror={() => (failed = src)}
/>
