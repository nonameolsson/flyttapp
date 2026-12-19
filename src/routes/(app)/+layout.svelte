<script lang="ts">
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { untrack } from 'svelte';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import { rememberLandlordNames } from '#lib/listings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { glow } from '#lib/theme/glow.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// On the server too, before the pages render; again when the data changes.
	rememberLandlordNames(untrack(() => data.landlordNames));
	$effect.pre(() => rememberLandlordNames(data.landlordNames));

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

	// The tab the user is heading to. It lights up the moment it is tapped, so
	// the tap is answered before the next page's data arrives.
	const shownRoute = $derived(navigating.to?.route.id ?? page.route.id);

	function isIn(route: string | null | undefined, link: Link['route']): boolean {
		return route === link || (link !== '/(app)' && !!route?.startsWith(`${link}/`));
	}
</script>

<a class="skip-link" href="#content">{m.nav_skip_link()}</a>

<header class="app-header">
	<div class="bar">
		<a href={resolve('/(app)')} class="brand"><HouseKey lit={glow.lit} />{m.app_name()}</a>
		<form method="POST" action="/logout" class="inline">
			<button type="submit" class="link">{m.nav_sign_out()}</button>
		</form>
	</div>
	<!-- Load every tab's code up front: there are few, and it keeps taps quick. -->
	<nav data-sveltekit-preload-code="eager">
		{#each links as link (link.route)}
			<a
				href={resolve(link.route)}
				aria-current={isIn(page.route.id, link.route) ? 'page' : undefined}
				data-active={isIn(shownRoute, link.route) || undefined}
			>
				{link.label()}
			</a>
		{/each}
	</nav>
	{#if navigating.to}
		<!-- Runs along the red rule while the next page loads; hidden for quick ones. -->
		<div class="nav-progress" aria-hidden="true"></div>
	{/if}
</header>

<main id="content" tabindex="-1">
	<!-- Offers the next setup step for this device on the feed only, not on every page. -->
	{#if page.route.id === '/(app)'}<SetupNudge />{/if}
	{@render children()}
</main>
