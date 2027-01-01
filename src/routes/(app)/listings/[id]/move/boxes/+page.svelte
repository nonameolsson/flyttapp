<script lang="ts">
	import { browser } from '$app/env';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import BoxesPage from './BoxesPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Flytten is about this home, and holds its plan. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
</script>

<!-- The page itself is a component, as it also opens from the phone without reception
     (src/lib/no-page/NoPage.svelte). -->
<BoxesPage {data} {inTab} />
