<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// The search in parts: your own wishes, the household's areas, the places
	// travel times are measured to, and its landlords (spec 7.2, 7.8, 7.10).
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
			route: '/(app)/search/places',
			href: resolve('/(app)/search/places'),
			label: m.search_nav_places()
		},
		{
			route: '/(app)/search/landlords',
			href: resolve('/(app)/search/landlords'),
			label: m.search_nav_landlords()
		}
	]);
</script>

<SectionLayout {sections} label={m.search_nav_label()}>
	{@render children()}
</SectionLayout>
