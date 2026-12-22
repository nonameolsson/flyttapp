<script lang="ts">
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { pageOpened } from '#lib/instant/instant.ts';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import InboxLink from '#lib/notifications/InboxLink.svelte';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { rememberLandlordNames } from '#lib/listings/labels.ts';
	import { pageMove } from '#lib/motion/page-transition.ts';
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

	// Unread notifications, in the header and on the app's icon.
	$effect.pre(() => unread.follow(data.unreadNotifications));

	// A tapped push is marked opened by the service worker while its page loads,
	// so the count that came with the page may still include it.
	onMount(() => {
		const opened = (event: MessageEvent<{ type?: string } | null>) => {
			if (event.data?.type === 'notifications-opened') void unread.refresh();
		};
		navigator.serviceWorker?.addEventListener('message', opened);
		const late = unread.count > 0 ? setTimeout(() => void unread.refresh(), 3000) : undefined;
		return () => {
			navigator.serviceWorker?.removeEventListener('message', opened);
			clearTimeout(late);
		};
	});

	type Link = {
		route: '/(app)' | '/(app)/search' | '/(app)/finances' | '/(app)/settings' | '/(app)/admin';
		label: () => string;
	};

	const links: Link[] = $derived([
		{ route: '/(app)', label: () => m.nav_home() },
		{ route: '/(app)/search', label: () => m.nav_search() },
		{ route: '/(app)/finances', label: () => m.nav_finances() },
		{ route: '/(app)/settings', label: () => m.nav_settings() },
		// Only admins see the admin tab; the page itself checks again.
		...(data.isAdmin ? [{ route: '/(app)/admin' as const, label: () => m.nav_admin() }] : [])
	]);

	// The tab the user is heading to. It lights up the moment it is tapped, so
	// the tap is answered before the next page's data arrives.
	const shownRoute = $derived(navigating.to?.route.id ?? page.route.id);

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
	afterNavigate(({ to }) => {
		if (to) void pageOpened(to.url);
		// The list marks what it shows as read, and the count follows from that.
		if (to?.route.id !== '/(app)/notifications') unread.refreshIfOld();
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

<svelte:document
	onvisibilitychange={() => document.visibilityState === 'visible' && unread.refresh()}
/>

<a class="skip-link" href="#content">{m.nav_skip_link()}</a>

<header class="app-header">
	<div class="bar">
		<a href={resolve('/(app)')} class="brand"><HouseKey lit={glow.lit} />{m.app_name()}</a>
		<div class="bar-end">
			<InboxLink
				unread={browser ? unread.count : data.unreadNotifications}
				current={page.route.id === '/(app)/notifications'}
			/>
			<form method="POST" action="/logout" class="inline">
				<button type="submit" class="link">{m.nav_sign_out()}</button>
			</form>
		</div>
	</div>
	<!-- Load every tab's code up front: there are few, and it keeps taps quick. -->
	<nav data-sveltekit-preload-code="eager" {@attach tabRow}>
		{#each links as link (link.route)}
			<a
				href={resolve(link.route)}
				aria-current={isIn(page.route.id, link.route) ? 'page' : undefined}
				data-active={isIn(shownRoute, link.route) || undefined}
			>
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

<main id="content" tabindex="-1">
	<!-- Offers the next setup step for this device on the feed only, not on every page. -->
	{#if page.route.id === '/(app)'}<SetupNudge />{/if}
	{@render children()}
</main>

<FailureSlip />
