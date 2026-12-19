<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<!-- The navy shell, light and dark, colours the browser bar and the installed app's title bar. -->
	<meta name="theme-color" content="#14295a" media="(prefers-color-scheme: light)" />
	<meta name="theme-color" content="#0d1a3d" media="(prefers-color-scheme: dark)" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-title" content="Flyttapp" />
</svelte:head>

{@render children()}
