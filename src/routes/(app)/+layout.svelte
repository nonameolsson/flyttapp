<script lang="ts">
	import { resolve } from '$app/paths';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { untrack } from 'svelte';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { pageOpened } from '#lib/instant/instant.ts';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import InboxLink from '#lib/notifications/InboxLink.svelte';
	import { rememberLandlordNames } from '#lib/listings/labels.ts';
	import { pageMove } from '#lib/motion/page-transition.ts';
	import TabIcon, { type TabIconName } from '#lib/nav/TabIcon.svelte';
	import { openedFrom, rememberLoaded, rememberOpened } from '#lib/nav/opened-from.ts';
	import { hidesTabs, topBar } from '#lib/nav/top-bar.ts';
	import FailureSlip from '#lib/optimistic/FailureSlip.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import HouseKey from '#lib/theme/HouseKey.svelte';
	import { glow } from '#lib/theme/glow.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// On the server too, before the pages render; again when the data changes.
	rememberLandlordNames(untrack(() => data.landlordNames));
	$effect.pre(() => rememberLandlordNames(data.landlordNames));

	// A search area was added, changed or removed since the last fetch: fetch
	// for it now rather than at the next hourly run (spec 7.10).
	$effect(() => {
		const { areas_changed_at } = data.household;
		if (areas_changed_at && areasNeedFetch(data.household)) {
			untrack(() => void areaRefresh.start(areas_changed_at));
		}
	});

	// Changelog entries this device has not seen mark the Settings tab, until Nyheter is opened.
	$effect(() => whatsNew.follow(data.changelogAnchors));

	type Link = {
		route: '/(app)' | '/(app)/search' | '/(app)/finances' | '/(app)/settings' | '/(app)/admin';
		label: () => string;
		icon: TabIconName;
	};

	const links: Link[] = $derived([
		{ route: '/(app)', label: () => m.nav_home(), icon: 'home' },
		{ route: '/(app)/search', label: () => m.nav_search(), icon: 'search' },
		{ route: '/(app)/finances', label: () => m.nav_finances(), icon: 'finances' },
		{ route: '/(app)/settings', label: () => m.nav_settings(), icon: 'settings' },
		// Only admins see the admin tab; the page itself checks again.
		...(data.isAdmin
			? [{ route: '/(app)/admin' as const, label: () => m.nav_admin(), icon: 'admin' as const }]
			: [])
	]);

	// The tab the user is heading to. It lights up the moment it is tapped, so
	// the tap is answered before the next page's data arrives.
	const shownRoute = $derived(navigating.to?.route.id ?? page.route.id);

	// A phone's top bar: the page's title and the way back (src/lib/nav/top-bar.ts).
	const bar = $derived(page.error ? null : topBar(page.route.id, page.data));
	/** The page's own heading has scrolled up under the bar, which then says it. */
	let headingPassed = $state(false);
	const namesParent = $derived(!!bar?.ownHeading && !headingPassed);

	function headingWatch(main: HTMLElement) {
		$effect(() => {
			void page.url.pathname;
			headingPassed = false;
			const heading = bar?.ownHeading ? main.querySelector('h1') : null;
			if (!heading) return;
			const observer = new IntersectionObserver(
				([entry]) => {
					const top = entry.rootBounds?.top ?? 0;
					headingPassed = !entry.isIntersecting && entry.boundingClientRect.top < top;
				},
				// The bar covers this much of the screen.
				{ rootMargin: '-52px 0px 0px' }
			);
			observer.observe(heading);
			return () => observer.disconnect();
		});
	}

	/**
	 * Back to the page this one was opened from is a real step back, so a list
	 * is where the member left it. From a notification or a shared link there
	 * is no such page, and the arrow is a plain link.
	 */
	function goBack(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (openedFrom() !== event.currentTarget.pathname) return;
		event.preventDefault();
		history.back();
	}

	// Page transitions (DESIGN.md, Motion): the header stays, the page under it
	// slides or crossfades. A listing's street sign travels from its key tag
	// to the listing page's heading and back. Browsers without view
	// transitions just change the page.
	onNavigate((navigation) => {
		if (!document.startViewTransition) return;
		const move = pageMove(
			navigation.from && { routeId: navigation.from.route.id, path: navigation.from.url.pathname },
			navigation.to && { routeId: navigation.to.route.id, path: navigation.to.url.pathname }
		);
		if (move === 'none') return;

		const root = document.documentElement;
		/** The key tag heading that links to a path, on the feed. */
		const tagHeading = (path: string | undefined) =>
			path
				? document
						.querySelector(`.coupon-title[href="${CSS.escape(path)}"]`)
						?.closest<HTMLElement>('.coupon-heading')
				: null;
		const named: HTMLElement[] = [];
		// Under reduced motion the heading does not travel: the page just crossfades.
		const travel = !matchMedia('(prefers-reduced-motion: reduce)').matches;
		const name = (element: HTMLElement | null | undefined, as = 'listing-title') => {
			if (!element || !travel) return;
			element.style.viewTransitionName = as;
			named.push(element);
		};

		/** The listing page's heading, and the lines under it that make way for it. */
		const listingHeading = () => {
			const subtitle = document.querySelector<HTMLElement>('.listing-subtitle');
			if (subtitle) name(subtitle, 'listing-subtitle');
			return document.querySelector<HTMLElement>('h1.listing-heading');
		};

		root.dataset.pageMove = move;
		// Opening a listing: the tapped tag's heading is the one that travels.
		const tag = move === 'forward' ? tagHeading(navigation.to?.url.pathname) : null;
		name(tag);
		if (move === 'back') name(listingHeading());

		return new Promise<void>((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete.catch(() => {});
				if (tag) name(listingHeading());
				// Back on the feed: the tag of the listing just left takes the heading.
				if (move === 'back') name(tagHeading(navigation.from?.url.pathname));
			});
			const cleanUp = () => {
				delete root.dataset.pageMove;
				for (const element of named) element.style.viewTransitionName = '';
			};
			transition.finished.then(cleanUp, cleanUp);
		});
	});

	// A page shown from memory catches up with the server, and the pages one tap
	// away are fetched ahead (src/lib/instant/).
	afterNavigate(({ from, to, type }) => {
		const opened = type === 'link' && from && from.url.pathname !== to?.url.pathname;
		if (opened) rememberOpened(from.url.pathname);
		else if (type === 'enter') rememberLoaded();
		if (to) void pageOpened(to.url);
	});

	/**
	 * The tab row scrolls sideways on a narrow phone: mark which ends have
	 * more tabs, for the fade, and keep the tab being opened in view.
	 */
	function tabRow(nav: HTMLElement) {
		const update = () => {
			const more = nav.scrollWidth - nav.clientWidth;
			nav.toggleAttribute('data-more-start', nav.scrollLeft > 1);
			nav.toggleAttribute('data-more-end', more > 1 && nav.scrollLeft < more - 1);
		};
		nav.addEventListener('scroll', update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(nav);

		$effect(() => {
			void shownRoute;
			const tab = nav.querySelector<HTMLElement>('[data-active]');
			if (!tab) return;
			const row = nav.getBoundingClientRect();
			const box = tab.getBoundingClientRect();
			if (box.right > row.right) nav.scrollLeft += box.right - row.right + 40;
			else if (box.left < row.left) nav.scrollLeft -= row.left - box.left + 40;
			update();
		});

		return () => {
			nav.removeEventListener('scroll', update);
			observer.disconnect();
		};
	}

	function isIn(route: string | null | undefined, link: Link['route']): boolean {
		// A listing and the compare page belong to the feed's tab, so the header
		// holds still on the way in.
		if (link === '/(app)') {
			return (
				route === link || route === '/(app)/compare' || !!route?.startsWith('/(app)/listings/')
			);
		}
		return route === link || !!route?.startsWith(`${link}/`);
	}
</script>

<a class="skip-link" href="#content">{m.nav_skip_link()}</a>

<!-- One header, two layouts (app.css): on a wide screen the app's name over a
     row of tabs, on a phone the page's title, with the tabs at the bottom. -->
<header class="app-header" data-no-tabs={hidesTabs(page.route.id) || undefined}>
	<div class="bar">
		{#if bar?.back}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in top-bar.ts -->
			<a class="bar-back" href={bar.back.href} aria-label={bar.back.label} onclick={goBack}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
					<path d="M19.5 12H5M11 5.5 4.5 12l6.5 6.5" />
				</svg>
				{#if namesParent}<span>{bar.back.label}</span>{/if}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		<a href={resolve('/(app)')} class="brand" class:titled={bar} class:gives-way={bar?.back}>
			<HouseKey lit={glow.lit} /><span class="brand-name">{m.app_name()}</span>
		</a>
		{#if bar && !namesParent}
			<!-- The page's heading says the same to a screen reader. -->
			<span class="bar-title" aria-hidden="true">{bar.title}</span>
		{/if}
		<div class="bar-end">
			<InboxLink
				unread={data.unreadNotifications}
				current={page.route.id === '/(app)/notifications'}
			/>
			<form method="POST" action="/logout" class="inline sign-out-link">
				<button type="submit" class="link">{m.nav_sign_out()}</button>
			</form>
		</div>
	</div>
	<!-- Load every tab's code up front: there are few, and it keeps taps quick. -->
	<nav aria-label={m.nav_label()} data-sveltekit-preload-code="eager" {@attach tabRow}>
		{#each links as link (link.route)}
			<a
				href={resolve(link.route)}
				aria-current={isIn(page.route.id, link.route) ? 'page' : undefined}
				data-active={isIn(shownRoute, link.route) || undefined}
			>
				<TabIcon name={link.icon} />
				{link.label()}
				{#if link.route === '/(app)/settings' && whatsNew.count > 0}
					<span class="tab-new" aria-hidden="true"></span>
					<span class="visually-hidden">{m.changelog_unseen({ count: whatsNew.count })}</span>
				{/if}
			</a>
		{/each}
	</nav>
	{#if navigating.to}
		<!-- Runs along the red rule while the next page loads; hidden for quick ones. -->
		<div class="nav-progress" aria-hidden="true"></div>
	{/if}
</header>

<main
	id="content"
	tabindex="-1"
	data-title-in-bar={(bar && !bar.ownHeading) || undefined}
	{@attach headingWatch}
>
	<!-- Offers the next setup step for this device on the feed only, not on every page. -->
	{#if page.route.id === '/(app)'}<SetupNudge />{/if}
	{@render children()}
</main>

<FailureSlip />
