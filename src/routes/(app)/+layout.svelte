<script lang="ts">
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { pageOpened, reloadPage } from '#lib/instant/instant.ts';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import InboxLink from '#lib/notifications/InboxLink.svelte';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { rememberLandlordNames } from '#lib/listings/labels.ts';
	import { moreToCome, pageMoves, pageShown, watchTaps } from '#lib/motion/at-rest.ts';
	import { pageMove, tabWay, type MoveBy, type MovePage } from '#lib/motion/page-transition.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import TabIcon, { type TabIconName } from '#lib/nav/TabIcon.svelte';
	import {
		historyIndex,
		isStepUp,
		openedFrom,
		rememberLoaded,
		rememberOpened,
		type Opener
	} from '#lib/nav/opened-from.ts';
	import {
		readTabPlaces,
		rememberTabPlace,
		type TabPlace,
		type TabPlaces
	} from '#lib/nav/tab-places.ts';
	import { hidesTabs, pageName, PHONE_SHELL, topBar } from '#lib/nav/top-bar.ts';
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

	// Changelog entries the member has not seen, on any device, mark the Settings tab, until Nyheter is opened.
	$effect(() => whatsNew.follow(data.changelogAnchors, data.profile.changelog_seen));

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
	const bar = $derived(
		page.error
			? null
			: topBar(page.route.id, { ...page.data, box: page.url.searchParams.has('box') })
	);
	/** The page's own heading has scrolled up under the bar, which then says it. */
	let headingPassed = $state(false);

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

	const plainTap = (event: MouseEvent) =>
		!(event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

	/** The page the open one was opened from: where the arrow leads, and what it says. */
	let opener = $state.raw<(Opener & { openPath: string }) | null>(null);
	const openedBy = $derived(opener?.openPath === page.url.pathname ? opener : null);
	const back = $derived.by(() => {
		if (openedBy && !bar?.back?.within && (bar?.back || openedBy.across)) {
			const { path, name } = openedBy;
			return { href: path, name, label: m.nav_back_to({ name }) };
		}
		return bar?.back ? { ...bar.back, name: bar.back.label } : null;
	});
	/** The bar says where the arrow leads. A tab's own page is named by its section menu. */
	const namesParent = $derived(bar?.ownHeading ? !headingPassed : !bar?.back && !!openedBy?.across);

	// On a phone each tab opens where the member left it (src/lib/nav/tab-places.ts).
	const phone = new MediaQuery(PHONE_SHELL, false);
	let places = $state.raw<TabPlaces>({});
	onMount(() => (places = readTabPlaces()));

	/** The page being left, for the arrow of the next one and for its own tab. */
	let left: { path: string; name: string | null; y: number; opener: Opener | null } | null = null;
	/** How far down to open the next page, and where its arrow leads, when it was open before. */
	let returning: { path: string; y: number; opener: Opener | null } | null = null;
	let lastIndex: number | null = null;
	/**
	 * The tab or arrow last tapped and the page it leads to. Another link may be
	 * tapped before that page has loaded: it counts only for its own page.
	 */
	let tapped: { type: 'tab' | 'arrow'; path: string } | null = null;
	/** What set off the navigation that is about to show its page. */
	let movedBy: MoveBy = { type: 'link', across: false };

	const pathOf = (href: string) => new URL(href, location.href).pathname;

	function reopen(path: string, y: number, from: Opener | null, replace = false) {
		returning = { path: pathOf(path), y, opener: from };
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- a page that was open before
		void goto(path, { replaceState: replace });
	}

	/**
	 * Back to the page this one was opened from is a real step back, so a list
	 * is where the member left it. From a notification or a shared link there
	 * is no such page, and the arrow is a plain link.
	 */
	function goBack(event: MouseEvent) {
		// A step within the page is a plain link.
		if (!plainTap(event) || bar?.back?.within) return;
		const from = openedFrom();
		tapped = { type: 'arrow', path: pathOf(from?.path ?? back?.href ?? '/') };
		if (!from) return;
		event.preventDefault();
		if (from.steps > 0) history.go(-from.steps);
		// In its place: the browser's own way back then leads on, not into this page again.
		else reopen(from.path, from.y, null, true);
	}

	/** A tab opens where it was left; the open tab goes to its start, and from there to the top. */
	function openTab(event: MouseEvent, link: Link['route']) {
		if (!plainTap(event)) return;
		tapped = { type: 'tab', path: pathOf(tabHref(link)) };
		if (!phone.current) return;
		const start = resolve(link);
		// While another page is on its way, the open tab leads back here instead.
		if (isIn(page.route.id, link)) {
			if (navigating.to || moreToCome() || location.pathname + location.search !== start) return;
			event.preventDefault();
			const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
			scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
		} else if (places[start]) {
			event.preventDefault();
			const { path, y, opener: from } = places[start];
			reopen(path, y, from);
		}
	}

	function tabHref(link: Link['route']): string {
		const start = resolve(link);
		const place: TabPlace | undefined = phone.current ? places[start] : undefined;
		return place && !isIn(page.route.id, link) ? place.path : start;
	}

	beforeNavigate(({ willUnload }) => {
		if (willUnload) return;
		// The feed changes its address without a navigation: `page.url` is then the old one.
		const { pathname, search, searchParams } = page.shallow?.url ?? page.url;
		left = page.error
			? null
			: {
					path: pathname + search,
					name: pageName(page.route.id, page.data, searchParams),
					y: scrollY,
					opener: opener?.openPath === pathname ? opener : null
				};
	});

	/** What the arrow of a page that was just opened leads to. */
	function openerOf(to: { url: URL; route: { id: string | null } }, type: string): Opener | null {
		if (type !== 'link' || movedBy.type !== 'link' || !left?.name) return null;
		const { path, name, y, opener: behind } = left;
		if (movedBy.across) return { path, name, y, steps: 1, across: true };
		if (topBar(to.route.id, {})?.back) {
			return isStepUp(path, to.url.pathname) ? null : { path, name, y, steps: 1 };
		}
		// On to another section: the arrow still leads out of the tab.
		return behind?.across ? { ...behind, steps: behind.steps && behind.steps + 1 } : null;
	}

	/** Keeps where the new page was opened from, and the place in the tab that was left. */
	function keepTrail(
		from: { url: URL; route: { id: string | null } } | null,
		to: { url: URL; route: { id: string | null } },
		type: string
	) {
		const index = historyIndex();
		if (type === 'enter') {
			rememberLoaded((path) =>
				pageName(`/(app)${path === '/' ? '' : path}`, {}, new URLSearchParams())
			);
		} else if (returning?.path === to.url.pathname) {
			rememberOpened(returning.opener);
			scrollTo(0, returning.y);
		} else if (
			type !== 'popstate' &&
			index !== lastIndex &&
			from?.url.pathname !== to.url.pathname
		) {
			rememberOpened(openerOf(to, type));
		}
		returning = null;
		lastIndex = index;

		const now = openedFrom();
		opener = now && { ...now, openPath: to.url.pathname };

		const tab = links.find((link) => isIn(from?.route.id, link.route));
		// Not a page opened from another tab: it was on top of that one, and is not where this tab was.
		if (tab && left && !left.opener?.across && !isIn(to.route.id, tab.route)) {
			const { path, y, opener: behind } = left;
			places = rememberTabPlace(places, resolve(tab.route), { path, y, opener: behind });
		}
	}

	type Place = { url: URL; route: { id: string | null } } | null;
	const tabOf = (at: Place) => links.find((link) => isIn(at?.route.id, link.route))?.route ?? null;

	/** A page as the transitions see it: which page it lies under, and which it was opened from. */
	const movePage = (at: Place): MovePage | null => {
		if (!at) return null;
		const parent = topBar(at.route.id, {})?.back;
		return {
			routeId: at.route.id,
			path: at.url.pathname,
			parent: parent ? pathOf(parent.href) : null,
			opener: opener?.openPath === at.url.pathname ? pathOf(opener.path) : null
		};
	};

	function whatMoved(navigation: Parameters<Parameters<typeof onNavigate>[0]>[0]): MoveBy {
		const { from, to, type } = navigation;
		if (tapped && tapped.path === to?.url.pathname) return { type: tapped.type };
		if (type === 'popstate') {
			const back = navigation.delta < 0;
			// The entry stepped to is the open one already.
			const entry = back ? openedBy : openedFrom();
			// A page that its tab opened again has the tab before it behind it.
			if (back && entry?.steps === 0) return { type: 'tab' };
			return {
				type: 'history',
				steps: navigation.delta,
				across: !!entry?.across && entry.steps === 1
			};
		}
		// A link to a page of another tab opens it on top of this one, on a phone.
		// Not to the list of homes: that is the start of everything.
		const target = movePage(to);
		const across =
			phone.current &&
			type === 'link' &&
			!!left?.name &&
			!!topBar(to?.route.id ?? null, {}) &&
			target?.parent === null &&
			to?.route.id !== '/(app)' &&
			tabOf(from) !== tabOf(to) &&
			movePage(from)?.opener !== target.path;
		return { type: 'link', across };
	}
	// A tapped push moves here without loading the app anew, so what is being
	// written stays (spec 7.4). The reload fetches what the push was about.
	onMount(() => {
		const tapped = (event: MessageEvent<{ type?: string; url?: string }>) => {
			if (event.data?.type !== 'notification-tapped' || !event.data.url) return;
			const target = new URL(event.data.url, location.origin);
			if (target.origin !== location.origin) return;
			event.ports[0]?.postMessage('ok');
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- a path from our own push
			void goto(target).then(reloadPage);
		};
		navigator.serviceWorker?.addEventListener('message', tapped);
		return () => navigator.serviceWorker?.removeEventListener('message', tapped);
	});

	onMount(watchTaps);

	/** Which way the open tab moves in a row: from the page that shows to the one on its way. */
	function wayIn(row: string) {
		const tabs = [...document.querySelectorAll(`${row} a`)];
		return tabWay(
			tabs.findIndex((tab) => tab.hasAttribute('aria-current')),
			tabs.findIndex((tab) => tab.hasAttribute('data-active'))
		);
	}

	/** Puts the page back in order after the transition under way. */
	let endMove: (() => void) | null = null;

	// Page transitions (DESIGN.md, Motion): the header stays, the page under it
	// slides or crossfades. On a wide screen a listing's street sign travels from
	// its key tag to the listing page's heading and back. Browsers without view
	// transitions just change the page.
	onNavigate((navigation) => {
		movedBy = whatMoved(navigation);
		tapped = null;
		if (!document.startViewTransition || moreToCome()) return;
		// A transition still running makes way for this one.
		endMove?.();
		// Swiping back from the screen's edge has already moved the page.
		if (navigation.type === 'popstate' && navigation.event.hasUAVisualTransition) return;
		const move = pageMove(movePage(navigation.from), movePage(navigation.to), movedBy);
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
		let ended = false;
		// Under reduced motion the heading does not travel: the page just crossfades.
		// Nor on a phone, where the whole page slides in and carries it along.
		const travel = !phone.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		const name = (element: HTMLElement | null | undefined, as = 'listing-title') => {
			if (!element || !travel || ended) return;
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
		// Within a tab its section menu holds still; otherwise it belongs to the page.
		root.toggleAttribute('data-same-tab', tabOf(navigation.from) === tabOf(navigation.to));
		// On a phone, pages beside each other pass sideways: a tab's, or a section's within it.
		const way = move === 'switch' ? (wayIn('.tab-bar') ?? wayIn('.section-nav')) : null;
		if (way) root.dataset.tabWay = way;
		else delete root.dataset.tabWay;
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
				if (ended) return;
				delete root.dataset.pageMove;
				root.removeAttribute('data-same-tab');
				delete root.dataset.tabWay;
				for (const element of named) element.style.viewTransitionName = '';
				ended = true;
				if (endMove === cleanUp) endMove = null;
			};
			endMove = cleanUp;
			pageMoves(transition);
			transition.finished.then(cleanUp, cleanUp);
		});
	});

	// A page shown from memory catches up with the server, and the pages one tap
	// away are fetched ahead (src/lib/instant/).
	afterNavigate(({ from, to, type }) => {
		pageShown();
		if (!to) return;
		keepTrail(from, to, type);
		void pageOpened(to.url);
		// The list marks what it shows as read, and the count follows from that.
		if (to.route.id !== '/(app)/notifications') unread.refreshIfOld();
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
				route === link ||
				route === '/(app)/compare' ||
				route === '/(app)/shortlists' ||
				!!route?.startsWith('/(app)/listings/')
			);
		}
		return route === link || !!route?.startsWith(`${link}/`);
	}
</script>

<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState !== 'visible') return;
		void unread.refresh();
		void whatsNew.refresh();
	}}
/>

<a class="skip-link" href="#content">{m.nav_skip_link()}</a>

<!-- Load every tab's code up front: there are few, and it keeps taps quick. -->
{#snippet tabs()}
	{#each links as link (link.route)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in tabHref() -->
		<a
			href={tabHref(link.route)}
			aria-current={isIn(page.route.id, link.route) ? 'page' : undefined}
			data-active={isIn(shownRoute, link.route) || undefined}
			onclick={(event) => openTab(event, link.route)}
		>
			<TabIcon name={link.icon} />
			{link.label()}
			{#if link.route === '/(app)/settings' && whatsNew.count > 0}
				<span class="tab-new" aria-hidden="true"></span>
				<span class="visually-hidden">{unseenLabel(whatsNew.count)}</span>
			{/if}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/each}
{/snippet}

<!-- One header, two layouts (app.css): on a wide screen the app's name over a
     row of tabs, on a phone the page's title. The phone's tabs come last in
     the page, as they stand on the screen; only one of the two rows is shown. -->
<header class="app-header" data-no-tabs={hidesTabs(page.route.id) || undefined}>
	<div class="bar">
		{#if back}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in top-bar.ts -->
			<a class="bar-back" href={back.href} aria-label={back.label} onclick={goBack}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
					<path d="M19.5 12H5M11 5.5 4.5 12l6.5 6.5" />
				</svg>
				{#if namesParent}<span>{back.name}</span>{/if}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{:else if bar}
			<!-- Only a mark: the Bostäder tab leads home. Its window still lights up. -->
			<span class="bar-mark"><HouseKey lit={glow.lit} /></span>
		{/if}
		<a href={resolve('/(app)')} class="brand" class:gives-way={bar}>
			<HouseKey lit={glow.lit} /><span class="brand-name">{m.app_name()}</span>
		</a>
		{#if bar && !namesParent}
			<!-- The page's heading says the same to a screen reader. -->
			<span class="bar-title" aria-hidden="true">{bar.title}</span>
		{/if}
		<div class="bar-end">
			{#if page.route.id === '/(app)' && !page.error}
				<!-- On a phone, where the feed's own buttons are gone. -->
				{#if page.data.askAvailable}
					<a class="bar-action" href={resolve('/(app)/listings/ask')} aria-label={m.ask_link()}>
						<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
							<path d="M4 3.5h16v13.5h-8.5L7 21v-4H4z" />
							<path d="M9.9 8.4a2.1 2.1 0 1 1 3.2 1.8c-.7.4-1.1.8-1.1 1.6M12 14.1v.2" />
						</svg>
					</a>
				{/if}
				<a
					class="bar-action"
					href={resolve('/(app)/listings/new')}
					aria-label={m.feed_add_listing()}
				>
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
						<path d="M12 5v14M5 12h14" />
					</svg>
				</a>
			{/if}
			<InboxLink
				unread={browser ? unread.count : data.unreadNotifications}
				current={page.route.id === '/(app)/notifications'}
			/>
			<form method="POST" action="/logout" class="inline sign-out-link">
				<button type="submit" class="link">{m.nav_sign_out()}</button>
			</form>
		</div>
	</div>
	<nav
		aria-label={m.nav_label()}
		data-sveltekit-preload-code="eager"
		{@attach tabRow}
		{@attach travellingMark}
	>
		{@render tabs()}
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

<nav
	class="tab-bar"
	aria-label={m.nav_label()}
	data-sveltekit-preload-code="eager"
	hidden={hidesTabs(page.route.id)}
	{@attach travellingMark}
>
	{@render tabs()}
</nav>

<FailureSlip />
