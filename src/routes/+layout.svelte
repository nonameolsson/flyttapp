<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { STARTUP_SCREENS, startupImage, startupMedia } from '#lib/install/startup-images.ts';
	import { holdPageSize } from '#lib/zoom/page-zoom.ts';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(holdPageSize);
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-title" content="Flyttapp" />
	{#each STARTUP_SCREENS as screen (startupImage(screen))}
		<link
			rel="apple-touch-startup-image"
			media={startupMedia(screen)}
			href={startupImage(screen)}
		/>
	{/each}
</svelte:head>

{@render children()}
