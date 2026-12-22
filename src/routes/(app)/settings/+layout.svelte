<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// The member's own settings, each part on its own page (spec 7.1, 7.4, 7.7),
	// and what is new in the app (spec 7.16).
	const sections: Section[] = $derived([
		{
			route: '/(app)/settings',
			href: resolve('/(app)/settings'),
			label: m.settings_nav_alerts()
		},
		{
			route: '/(app)/settings/household',
			href: resolve('/(app)/settings/household'),
			label: m.settings_nav_household()
		},
		{
			route: '/(app)/settings/device',
			href: resolve('/(app)/settings/device'),
			label: m.settings_nav_device()
		},
		{
			route: '/(app)/settings/account',
			href: resolve('/(app)/settings/account'),
			label: m.settings_nav_account()
		},
		{
			// What the app gained, from CHANGELOG.md; counts what the member has not seen.
			route: '/(app)/settings/changelog',
			href: resolve('/(app)/settings/changelog'),
			label: m.settings_nav_changelog(),
			attention: whatsNew.count,
			attentionLabel: unseenLabel(whatsNew.count)
		}
	]);
</script>

<SectionLayout {sections} label={m.settings_nav_label()} columns={3}>
	{@render children()}
</SectionLayout>
