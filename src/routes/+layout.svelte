<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { keepsApp, registerWorker } from '#lib/install/worker.ts';
	import { rememberHomeScreen } from '#lib/no-page/start-page.ts';
	import { holdPageSize } from '#lib/zoom/page-zoom.ts';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(holdPageSize);
	afterNavigate(({ to }) => {
		if (to && keepsApp(to.url.pathname)) registerWorker();
	});
	onMount(() => void rememberHomeScreen());
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-title" content="Flyttapp" />
</svelte:head>

{@render children()}
