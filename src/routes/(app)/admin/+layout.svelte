<script lang="ts">
	import { resolve } from '$app/paths';
	import { attentionCount, onlyTodos } from '#lib/admin-attention.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SectionLayout, { type Section } from '#lib/sections/SectionLayout.svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const sections: Section[] = $derived(
		[
			{
				route: '/(app)/admin',
				href: resolve('/(app)/admin'),
				label: m.admin_nav_overview(),
				under: ['/(app)/admin/log']
			},
			{
				route: '/(app)/admin/fetch',
				href: resolve('/(app)/admin/fetch'),
				label: m.admin_nav_fetch()
			},
			{
				route: '/(app)/admin/alerts',
				href: resolve('/(app)/admin/alerts'),
				label: m.admin_nav_alerts()
			},
			{
				route: '/(app)/admin/ai',
				href: resolve('/(app)/admin/ai'),
				label: m.admin_nav_ai(),
				under: ['/(app)/admin/ai/voice']
			},
			{
				route: '/(app)/admin/listings',
				href: resolve('/(app)/admin/listings'),
				label: m.admin_nav_listings()
			},
			{
				route: '/(app)/admin/households',
				href: resolve('/(app)/admin/households'),
				label: m.admin_nav_households()
			},
			{
				route: '/(app)/admin/landlords',
				href: resolve('/(app)/admin/landlords'),
				label: m.admin_nav_landlords()
			},
			{
				route: '/(app)/admin/admins',
				href: resolve('/(app)/admin/admins'),
				label: m.admin_nav_admins()
			},
			{
				route: '/(app)/admin/health',
				href: resolve('/(app)/admin/health'),
				label: m.admin_nav_health()
			}
		].map((section) => ({
			...section,
			attention: attentionCount(data.attention, section.route),
			calm: onlyTodos(data.attention, section.route)
		}))
	);
</script>

<SectionLayout {sections} label={m.admin_nav_label()}>
	<div class="admin">{@render children()}</div>
</SectionLayout>

<style>
	/* A card with a form spaces its lines itself; their own margins doubled it. */
	.admin :global(.card:has(> form) > :is(p, form, ul)) {
		margin-block: 0;
	}

	/* Nor does what stands last add to the card's own padding. */
	.admin :global(.card > :last-child:not(form)),
	.admin :global(.card li:last-child > form:last-child),
	.admin :global(.card li:last-child > form:last-child > :last-child) {
		margin-bottom: 0;
	}

	.admin :global(.card > ul.entries:last-child > li:last-child) {
		padding-bottom: 0;
	}

	.admin :global(.card:not([open]) > summary),
	.admin :global(.card:not([open]) > summary > h2) {
		margin-bottom: 0;
	}

	/* Lines short enough to read on a wide screen. */
	.admin :global(p.small) {
		max-width: 65ch;
	}

	/* Room for a thumb. */
	.admin :global(summary) {
		min-height: 2.75rem;
	}
</style>
