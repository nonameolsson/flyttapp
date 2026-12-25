<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Two parts (spec 7.5, 7.6): who the household is, and what goes to a landlord.
	const sections: Section[] = $derived([
		{
			route: '/(app)/finances',
			href: resolve('/(app)/finances'),
			label: m.finances_nav_about()
		},
		{
			route: '/(app)/finances/summary',
			href: resolve('/(app)/finances/summary'),
			label: m.finances_nav_application(),
			under: ['/(app)/finances/autofill']
		}
	]);
</script>

<SectionLayout {sections} label={m.finances_nav_label()} columns={2}>
	{@render children()}
</SectionLayout>
