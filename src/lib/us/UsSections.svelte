<script lang="ts">
	import type { Snippet } from 'svelte';
	import { browser } from '$app/env';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { lateQueuesLabel } from '#lib/queues.ts';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';

	/**
	 * The section menu of the pages under Vi (spec 7.13), whatever their
	 * address. On a phone the tab's own page lists them instead (/us).
	 */
	let { children }: { children: Snippet } = $props();

	const lateQueues = $derived(
		browser ? unread.lateQueues : (page.data as { lateQueues: number }).lateQueues
	);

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
		},
		{
			route: '/(app)/settings/household',
			href: resolve('/(app)/settings/household'),
			label: m.settings_nav_household()
		},
		{
			route: '/(app)/us/furniture',
			href: resolve('/(app)/us/furniture'),
			label: m.furniture_title()
		},
		{
			route: '/(app)/search/places',
			href: resolve('/(app)/search/places'),
			label: m.search_nav_places()
		},
		{
			route: '/(app)/search/queues',
			href: resolve('/(app)/search/queues'),
			label: m.search_nav_queues(),
			attention: lateQueues,
			attentionLabel: lateQueuesLabel(lateQueues)
		},
		{
			route: '/(app)/settings',
			href: resolve('/(app)/settings'),
			label: m.settings_nav_alerts()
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
			route: '/(app)/us/features',
			href: resolve('/(app)/us/features'),
			label: m.can_title()
		},
		{
			// What the app gained, from CHANGELOG.md; counts what the member has not seen.
			route: '/(app)/settings/changelog',
			href: resolve('/(app)/settings/changelog'),
			label: m.settings_nav_changelog(),
			attention: whatsNew.count,
			attentionLabel: unseenLabel(whatsNew.count),
			// Red says that something needs the member.
			calm: true
		},
		// Only admins see it; the page itself checks again.
		...(page.data.isAdmin
			? [{ route: '/(app)/admin', href: resolve('/(app)/admin'), label: m.nav_admin() }]
			: [])
	]);
</script>

<SectionLayout {sections} label={m.us_nav_label()} columns={5} onPhone={false}>
	{@render children()}
</SectionLayout>
