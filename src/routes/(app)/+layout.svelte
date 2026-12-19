<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const links = [
		{ route: '/(app)', label: () => m.nav_home() },
		{ route: '/(app)/household', label: () => m.nav_household() },
		{ route: '/(app)/settings', label: () => m.nav_settings() }
	] as const;
</script>

<header class="app-header">
	<a href={resolve('/(app)')} class="brand">{m.app_name()}</a>
	<nav>
		{#each links as link (link.route)}
			<a
				href={resolve(link.route)}
				aria-current={page.route.id === link.route ? 'page' : undefined}
			>
				{link.label()}
			</a>
		{/each}
		<form method="POST" action="/logout">
			<button type="submit" class="link">{m.nav_sign_out()}</button>
		</form>
	</nav>
</header>

<main>
	{@render children()}
</main>
