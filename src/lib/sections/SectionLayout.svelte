<script lang="ts" module>
	export type Section = {
		/** The section's route id, to tell which one is open. */
		route: string;
		/** Its link, from resolve(). */
		href: string;
		label: string;
		/** Things in the section that need someone to act, or that are new. */
		attention?: number;
		/** What the count says to a screen reader; by default "N to act on". */
		attentionLabel?: string;
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { navigating, page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A page split into sections, with a section menu: stubs above the content
	 * on the phone, a sticky column beside it on desktop (admin, household).
	 */
	let {
		sections,
		label,
		columns = 3,
		children
	}: {
		sections: Section[];
		/** The menu's accessible name. */
		label: string;
		/** Stubs per row on the phone. */
		columns?: number;
		children: Snippet;
	} = $props();

	// Lights up the section being opened at the tap, like the main tabs.
	const shownRoute = $derived(navigating.to?.route.id ?? page.route.id);

	/** A section is open on its own page and on the pages under it. */
	function isIn(route: string | null | undefined, section: Section): boolean {
		if (!route) return false;
		if (route === section.route) return true;
		// The first section is the parent of the others, so only its own page counts.
		const nested = sections.some((s) => s !== section && s.route.startsWith(`${section.route}/`));
		return !nested && route.startsWith(`${section.route}/`);
	}
</script>

<div class="sections" style:--columns={columns}>
	<nav class="section-nav" aria-label={label} data-sveltekit-preload-code="eager">
		<ul>
			{#each sections as section (section.route)}
				<li>
					<!-- The links come resolved from the page that lists the sections. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={section.href}
						aria-current={isIn(page.route.id, section) ? 'page' : undefined}
						data-active={isIn(shownRoute, section) || undefined}
					>
						<span class="label">{section.label}</span>
						{#if section.attention}
							<span class="attention">
								<span aria-hidden="true">{section.attention}</span>
								<span class="visually-hidden">
									{section.attentionLabel ?? m.admin_nav_attention({ count: section.attention })}
								</span>
							</span>
						{/if}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
	</nav>

	<div class="section-content">
		{@render children()}
	</div>
</div>

<style>
	/* Section menu: ticket stubs on the phone, all in view; a column of
	   stubs beside the content on desktop. The open section is navy. */
	.sections {
		max-width: none;
	}

	/* Holds still while the section under it changes (page transitions). */
	.section-nav {
		view-transition-name: section-nav;
	}

	.section-nav ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		--gap: 0.375rem;
		/* As many stubs per row as asked for, fewer when enlarged text would
		   run a label out of its stub. */
		grid-template-columns: repeat(
			auto-fill,
			minmax(
				min(
					100%,
					max(5.5rem, (100% - (var(--columns) - 1) * var(--gap)) / var(--columns) - 0.01px)
				),
				1fr
			)
		);
		gap: var(--gap);
	}

	.section-nav li {
		margin: 0;
	}

	.section-nav a {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		min-height: 2.75rem;
		padding: 0.25rem;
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

	.section-nav .label {
		min-width: 0;
	}

	@media (hover: hover) {
		.section-nav a:hover {
			border-color: var(--color-keyline);
		}
	}

	.section-nav a[data-active] {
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
		background: var(--color-action);
		color: var(--color-action-text);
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

	.section-content {
		min-width: 0;
		margin-top: 0.25rem;
	}

	/* The top bar shows the heading there, so the content starts by itself. */
	@media (max-width: 39.99rem) {
		.section-content {
			margin-top: 0.75rem;
		}
	}

	@media (min-width: 64rem) {
		.sections {
			display: grid;
			grid-template-columns: 12rem minmax(0, 52rem);
			gap: 0 2.5rem;
			align-items: start;
		}

		/* Stays beside the content, just under the header's pinned tabs and rule. */
		.section-nav {
			position: sticky;
			top: calc(var(--app-tabs-height) + 4px + 1rem);
			margin-top: 0.75rem;
		}

		.section-nav ul {
			grid-template-columns: 1fr;
			gap: 0.25rem;
		}

		.section-nav a {
			justify-content: space-between;
			text-align: left;
			font-size: 1.05rem;
			padding: 0.25rem 0.75rem;
			background: transparent;
			border-color: transparent;
		}

		@media (hover: hover) {
			.section-nav a:hover {
				background: var(--color-surface);
				border-color: var(--color-border);
			}
		}

		.section-nav a[data-active] {
			background: var(--color-accent);
			border-color: var(--color-accent);
		}

		.section-content {
			margin-top: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.section-nav a {
			transition: none;
		}
	}
</style>
