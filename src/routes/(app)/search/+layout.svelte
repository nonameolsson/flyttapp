<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { tabOf } from '#lib/nav/tabs.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import UsSections from '#lib/us/UsSections.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// What the household is looking for: each member's own wishes, the areas and
	// the landlords (spec 7.2, 7.10). Its places and housing queues keep their
	// addresses here, but are listed under Vi (src/lib/nav/tabs.ts).
	const sections: Section[] = $derived([
		{
			route: '/(app)/search',
			href: resolve('/(app)/search'),
			label: m.search_nav_wishes()
		},
		{
			route: '/(app)/search/areas',
			href: resolve('/(app)/search/areas'),
			label: m.search_nav_areas()
		},
		{
			route: '/(app)/search/landlords',
			href: resolve('/(app)/search/landlords'),
			label: m.search_nav_landlords()
		}
	]);
</script>

{#if tabOf(page.route.id) === 'us'}
	<UsSections>
		{@render children()}
	</UsSections>
{:else}
	<SectionLayout {sections} label={m.search_nav_label()}>
		{@render children()}
	</SectionLayout>
{/if}
