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
		/** The count is ordinary work, nothing broken: it is not red. */
		calm?: boolean;
		/** Other pages where this section is the open one. */
		under?: string[];
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { navigating, page } from '$app/state';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A page split into sections, with a section menu: one row on the phone that
	 * stays under the top bar (or none there, `onPhone`), stubs above the content on a wider screen, and a
	 * sticky column beside it on desktop.
	 */
	let {
		sections,
		label,
		columns = 3,
		onPhone = true,
		children
	}: {
		sections: Section[];
		/** The menu's accessible name. */
		label: string;
		/** Stubs per row on a screen between a phone and a computer. */
		columns?: number;
		/** Off where a page of its own lists the sections on a phone, and its arrow leads back there. */
		onPhone?: boolean;
		children: Snippet;
	} = $props();

	// Lights up the section being opened at the tap, like the main tabs. On the
	// way out of the menu's pages the open one stays lit until they are gone.
	const nextRoute = $derived(navigating.to?.route.id);
	const shownRoute = $derived(
		sections.some((section) => isIn(nextRoute, section)) ? nextRoute : page.route.id
	);

	/** A section is open on its own page and on the pages under it. */
	function isIn(route: string | null | undefined, section: Section): boolean {
		if (!route) return false;
		if (route === section.route || section.under?.includes(route)) return true;
		// The first section is the parent of the others, so only its own page counts.
		const nested = sections.some((s) => s !== section && s.route.startsWith(`${section.route}/`));
		return !nested && route.startsWith(`${section.route}/`);
	}

	let lastTap = { at: -Infinity, x: 0, y: 0 };

	/** A tap brings the open section to the middle, so the second half of a double tap meets another one. */
	function ignoreDoubleTap(event: MouseEvent) {
		const { timeStamp: at, clientX: x, clientY: y } = event;
		// The keyboard's clicks have no place.
		if (event.detail === 0) return;
		const same = at - lastTap.at < 400 && Math.hypot(x - lastTap.x, y - lastTap.y) < 24;
		lastTap = { at, x, y };
		if (same) event.preventDefault();
	}

	/** The dot at the row's edge and some air, in pixels. */
	const DOT_ROOM = 28;

	/**
	 * The phone's row scrolls sideways: marks which ends have more, for the
	 * fade, and brings the open section into view.
	 */
	function row(list: HTMLElement) {
		let shown = false;
		const update = () => {
			const more = list.scrollWidth - list.clientWidth;
			list.toggleAttribute('data-more-start', list.scrollLeft > 1);
			list.toggleAttribute('data-more-end', more > 1 && list.scrollLeft < more - 1);
			// A count scrolled out of view leaves a dot at that edge.
			const edge = list.getBoundingClientRect();
			const past: Record<'start' | 'end', HTMLElement[]> = { start: [], end: [] };
			for (const count of list.querySelectorAll<HTMLElement>('.attention')) {
				const box = count.getBoundingClientRect();
				// Where the dot stands a count is all but faded out, so it makes way for it.
				const side =
					more <= 1
						? null
						: box.right < edge.left + DOT_ROOM
							? 'start'
							: box.left > edge.right - DOT_ROOM
								? 'end'
								: null;
				count.toggleAttribute('data-past', side !== null);
				if (side) past[side].push(count);
			}
			for (const side of ['start', 'end'] as const) {
				const name = `data-waiting-${side}`;
				if (past[side].length === 0) list.parentElement?.removeAttribute(name);
				else {
					const calm = past[side].every((count) => count.classList.contains('calm'));
					list.parentElement?.setAttribute(name, calm ? 'calm' : '');
				}
			}
		};
		list.addEventListener('scroll', update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(list);

		$effect(() => {
			void shownRoute;
			// A count that comes or goes changes what waits past the edge.
			void sections;
			const open = list.querySelector<HTMLElement>('[data-active]');
			if (!open) return;
			const middle = list.getBoundingClientRect();
			const box = open.getBoundingClientRect();
			const by = box.left + box.width / 2 - (middle.left + middle.width / 2);
			// The menu opens in place; from there on the row glides, along with the mark.
			const glide = shown && !matchMedia('(prefers-reduced-motion: reduce)').matches;
			list.scrollBy({ left: by, behavior: glide ? 'smooth' : 'instant' });
			shown = true;
			update();
		});

		return () => {
			list.removeEventListener('scroll', update);
			observer.disconnect();
		};
	}
</script>

<div class="sections" style:--columns={columns}>
	<nav
		class="section-nav"
		class:wide-only={!onPhone}
		aria-label={label}
		data-sveltekit-preload-code="eager"
	>
		<ul {@attach row} {@attach travellingMark}>
			{#each sections as section (section.route)}
				<li>
					<!-- The links come resolved from the page that lists the sections. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={section.href}
						aria-current={isIn(page.route.id, section) ? 'page' : undefined}
						data-active={isIn(shownRoute, section) || undefined}
						onclick={ignoreDoubleTap}
					>
						<span class="label">{section.label}</span>
						{#if section.attention}
							<span class="attention" class:calm={section.calm}>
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
	/* Section menu: ticket stubs, all in view; a column of stubs beside the
	   content on desktop. The open section is navy. On a phone it is one row of
	   names, underlined like the feed's views, that stays under the top bar. */
	.sections {
		max-width: none;
	}

	/* Holds still while the section under it changes (page transitions). On the
	   way to or from another tab it belongs to the page, and moves with it. */
	:global(:root[data-same-menu]) .section-nav {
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
			color 150ms ease-out,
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

	/* Ordinary work that waits, so that red keeps meaning broken */
	.attention.calm {
		background: var(--color-muted);
		color: var(--color-bg);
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

	/* The phone's shell: PHONE_SHELL in src/lib/nav/top-bar.ts. */
	@media (max-width: 39.99rem),
		(max-width: 63.99rem) and (max-height: 28rem) and (pointer: coarse) {
		.section-nav {
			position: sticky;
			/* Under the bar and its rule. */
			top: calc(var(--app-tabs-height) + 4px);
			z-index: 3;
			margin: -1rem calc(-1 * max(0.75rem, env(safe-area-inset-right))) 0
				calc(-1 * max(0.75rem, env(safe-area-inset-left)));
			background: var(--color-bg);
			border-bottom: 1px solid var(--color-border);
		}

		.section-nav ul {
			display: flex;
			gap: 0;
			padding-inline: max(0.25rem, env(safe-area-inset-left))
				max(0.25rem, env(safe-area-inset-right));
			overflow-x: auto;
			overscroll-behavior-x: contain;
			scrollbar-width: none;
		}

		.section-nav.wide-only {
			display: none;
		}

		.section-nav.wide-only + .section-content {
			margin-top: 0;
		}

		/* Sections past the edge fade out, so the row shows that it scrolls. */
		.section-nav ul:global([data-more-end]) {
			mask-image: linear-gradient(to right, black calc(100% - 2.5rem), transparent);
		}

		.section-nav ul:global([data-more-start]) {
			mask-image: linear-gradient(to right, transparent, black 2.5rem);
		}

		.section-nav ul:global([data-more-start][data-more-end]) {
			mask-image: linear-gradient(
				to right,
				transparent,
				black 2.5rem,
				black calc(100% - 2.5rem),
				transparent
			);
		}

		/* Something waits past the edge: the tab's dot, over the fade. */
		.section-nav:global([data-waiting-start])::before,
		.section-nav:global([data-waiting-end])::after {
			content: '';
			position: absolute;
			top: 0.5rem;
			z-index: 1;
			width: 0.625rem;
			height: 0.625rem;
			border-radius: 50%;
			background: var(--color-action);
		}

		.section-nav:global([data-waiting-start='calm'])::before,
		.section-nav:global([data-waiting-end='calm'])::after {
			background: var(--color-muted);
		}

		.section-nav:global([data-waiting-start])::before {
			left: 0.375rem;
		}

		.section-nav:global([data-waiting-end])::after {
			right: 0.375rem;
		}

		/* A short row still reaches from edge to edge. */
		.section-nav li {
			flex: 1 0 auto;
		}

		.section-nav a {
			min-height: 44px;
			box-sizing: border-box;
			padding: 3px 0.5rem 0;
			background: none;
			border: none;
			border-bottom: 3px solid transparent;
			border-radius: 0;
			color: var(--color-muted);
			font-size: min(0.95rem, 5vw);
			white-space: nowrap;
		}

		/* The open section's mark travels from the one before (tab-mark.ts). */
		.section-nav a::before {
			content: '';
			position: absolute;
			inset: auto 0 -3px;
		}

		.section-nav a[data-active] {
			background: none;
			border-color: transparent;
			color: var(--color-text);
		}

		.section-nav a[data-active]::before {
			border-top: 3px solid var(--color-text);
		}

		/* Inside the row, whose edge would cut the ring. */
		.section-nav a:focus-visible {
			outline-offset: -4px;
		}

		.attention {
			position: static;
		}

		.attention:global([data-past]) {
			opacity: 0;
		}

		.section-content {
			margin-top: 1rem;
		}
	}

	/* Too low for one more bar: it scrolls away with the page. */
	@media (max-height: 34rem) {
		.section-nav {
			position: static;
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
			/* The hovered ground goes at once, or it would veil the arriving stub. */
			transition: color 150ms ease-out;
		}

		@media (hover: hover) {
			.section-nav a:hover {
				background: var(--color-surface);
				border-color: var(--color-border);
			}
		}

		/* The open section's stub slides down the column (tab-mark.ts), under
		   the names. Between a phone and a computer the stubs have a ground of
		   their own that would hide it, so there it only changes colour. */
		.section-nav ul {
			isolation: isolate;
		}

		.section-nav a::before {
			content: '';
			position: absolute;
			inset: -1px;
			z-index: -1;
			border-radius: var(--radius);
		}

		.section-nav a[data-active] {
			background: transparent;
			border-color: transparent;
		}

		.section-nav a[data-active]::before {
			background: var(--color-accent);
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
