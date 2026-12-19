<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// The household's parts, each on its own page (spec 7.1, 7.2, 7.6, 7.10).
	const sections: Section[] = $derived([
		{
			route: '/(app)/household',
			href: resolve('/(app)/household'),
			label: m.household_nav_members()
		},
		{
			route: '/(app)/household/areas',
			href: resolve('/(app)/household/areas'),
			label: m.household_nav_areas()
		},
		{
			route: '/(app)/household/landlords',
			href: resolve('/(app)/household/landlords'),
			label: m.household_nav_landlords()
		},
		{
			route: '/(app)/household/costs',
			href: resolve('/(app)/household/costs'),
			label: m.household_nav_costs()
		},
		{
			route: '/(app)/household/messages',
			href: resolve('/(app)/household/messages'),
			label: m.household_nav_templates()
		}
	]);
</script>

<SectionLayout {sections} label={m.household_nav_label()} columns={2}>
	{@render children()}
</SectionLayout>
