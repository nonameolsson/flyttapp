<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const links = [
		{ route: '/(app)', label: () => m.nav_home() },
		{ route: '/(app)/finances', label: () => m.nav_finances() },
		{ route: '/(app)/household', label: () => m.nav_household() },
		{ route: '/(app)/settings', label: () => m.nav_settings() }
	] as const;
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
	{@render children()}
</main>
