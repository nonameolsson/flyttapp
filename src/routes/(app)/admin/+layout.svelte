<script lang="ts">
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	type Section = {
		route:
			| '/(app)/admin'
			| '/(app)/admin/fetch'
			| '/(app)/admin/alerts'
			| '/(app)/admin/households'
			| '/(app)/admin/landlords'
			| '/(app)/admin/health';
		label: string;
		/** Things in the section that need someone to act. */
		attention: number;
	};

	const sections: Section[] = $derived([
		{ route: '/(app)/admin', label: m.admin_nav_overview(), attention: 0 },
		{
			route: '/(app)/admin/fetch',
			label: m.admin_nav_fetch(),
			attention: data.failingSources.length
		},
		{ route: '/(app)/admin/alerts', label: m.admin_nav_alerts(), attention: 0 },
		{ route: '/(app)/admin/households', label: m.admin_nav_households(), attention: 0 },
		{
			route: '/(app)/admin/landlords',
			label: m.admin_nav_landlords(),
			attention: data.pendingSuggestions
		},
		{ route: '/(app)/admin/health', label: m.admin_nav_health(), attention: data.problems.total }
	]);

	// Lights up the section being opened at the tap, like the main tabs.
	const shownRoute = $derived(navigating.to?.route.id ?? page.route.id);
</script>

<div class="admin">
	<nav class="admin-nav" aria-label={m.admin_nav_label()} data-sveltekit-preload-code="eager">
		<ul>
			{#each sections as section (section.route)}
				<li>
					<a
						href={resolve(section.route)}
						aria-current={page.route.id === section.route ? 'page' : undefined}
						data-active={shownRoute === section.route || undefined}
					>
						<span class="label">{section.label}</span>
						{#if section.attention > 0}
							<span class="attention">
								<span aria-hidden="true">{section.attention}</span>
								<span class="visually-hidden">
									{m.admin_nav_attention({ count: section.attention })}
								</span>
							</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
	</nav>

	<div class="admin-content">
		{@render children()}
	</div>
</div>

<style>
	/* Section menu: ticket stubs on the phone, all six in view; a column of
	   stubs beside the content on desktop. The open section is navy. */
	.admin {
		max-width: none;
	}

	.admin-nav ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.375rem;
	}

	.admin-nav li {
		margin: 0;
	}

	.admin-nav a {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		min-height: 2.75rem;
		padding: 0.25rem 0.5rem;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		color: var(--color-text);
		font-family: var(--font-label);
		font-weight: 700;
		font-size: 0.95rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-decoration: none;
		text-align: center;
		line-height: 1.1;
		transition:
			background-color 150ms ease-out,
			border-color 150ms ease-out;
	}

	.admin-nav .label {
		min-width: 0;
	}

	.admin-nav a:hover {
		border-color: var(--color-keyline);
	}

	.admin-nav a[data-active] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	/* How many things wait in a section: a small jet-red tab */
	.attention {
		flex: none;
		min-width: 1.35rem;
		padding: 0 0.3rem;
		border-radius: var(--radius);
		background: var(--color-red);
		color: var(--color-red-text);
		font-family: var(--font-carbon);
		font-size: 0.85rem;
		line-height: 1.35rem;
		text-align: center;
	}

	/* On the phone's stubs the count sits on the corner, so the label keeps its width */
	@media (max-width: 63.99rem) {
		.attention {
			position: absolute;
			top: -0.45rem;
			right: -0.3rem;
		}
	}

	.admin-content {
		min-width: 0;
		margin-top: 0.25rem;
	}

	@media (min-width: 64rem) {
		.admin {
			display: grid;
			grid-template-columns: 12rem minmax(0, 52rem);
			gap: 0 2.5rem;
			align-items: start;
		}

		.admin-nav {
			position: sticky;
			top: 1rem;
			margin-top: 0.75rem;
		}

		.admin-nav ul {
			grid-template-columns: 1fr;
			gap: 0.25rem;
		}

		.admin-nav a {
			justify-content: space-between;
			text-align: left;
			font-size: 1.05rem;
			padding: 0.25rem 0.75rem;
			background: transparent;
			border-color: transparent;
		}

		.admin-nav a:hover {
			background: var(--color-surface);
			border-color: var(--color-border);
		}

		.admin-nav a[data-active] {
			background: var(--color-accent);
			border-color: var(--color-accent);
		}

		.admin-content {
			margin-top: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.admin-nav a {
			transition: none;
		}
	}
</style>
