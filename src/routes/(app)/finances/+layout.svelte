<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// The money in parts: incomes, costs, and what goes to a landlord: the
	// summary and the message templates (spec 7.5, 7.6).
	const sections: Section[] = $derived([
		{
			route: '/(app)/finances',
			href: resolve('/(app)/finances'),
			label: m.finances_nav_incomes()
		},
		{
			route: '/(app)/finances/costs',
			href: resolve('/(app)/finances/costs'),
			label: m.finances_nav_costs()
		},
		{
			route: '/(app)/finances/summary',
			href: resolve('/(app)/finances/summary'),
			label: m.finances_nav_summary()
		},
		{
			route: '/(app)/finances/templates',
			href: resolve('/(app)/finances/templates'),
			label: m.finances_nav_templates()
		}
	]);
</script>

<SectionLayout {sections} label={m.finances_nav_label()} columns={2}>
	{@render children()}
</SectionLayout>
