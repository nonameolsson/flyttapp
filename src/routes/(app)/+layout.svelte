<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	type Link = {
		route: '/(app)' | '/(app)/finances' | '/(app)/household' | '/(app)/settings' | '/(app)/admin';
		label: () => string;
	};

	const links: Link[] = $derived([
		{ route: '/(app)', label: () => m.nav_home() },
		{ route: '/(app)/finances', label: () => m.nav_finances() },
		{ route: '/(app)/household', label: () => m.nav_household() },
		{ route: '/(app)/settings', label: () => m.nav_settings() },
		// Only admins see the admin tab; the page itself checks again.
		...(data.isAdmin ? [{ route: '/(app)/admin' as const, label: () => m.nav_admin() }] : [])
	]);
</script>

<a class="skip-link" href="#content">{m.nav_skip_link()}</a>

<header class="app-header">
	<div class="bar">
		<a href={resolve('/(app)')} class="brand">{m.app_name()}</a>
		<form method="POST" action="/logout" class="inline">
			<button type="submit" class="link">{m.nav_sign_out()}</button>
		</form>
	</div>
	<nav>
		{#each links as link (link.route)}
			<a
				href={resolve(link.route)}
				aria-current={page.route.id === link.route ||
				(link.route !== '/(app)' && page.route.id?.startsWith(`${link.route}/`))
					? 'page'
					: undefined}
			>
				{link.label()}
			</a>
		{/each}
	</nav>
</header>

<main id="content" tabindex="-1">
	<!-- Offers the next setup step for this device on the feed only, not on every page. -->
	{#if page.route.id === '/(app)'}<SetupNudge />{/if}
	{@render children()}
</main>
