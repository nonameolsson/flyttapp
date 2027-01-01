<script lang="ts">
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { afterNavigate, beforeNavigate, goto, onNavigate, pushState } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { areasNeedFetch } from '#lib/area.ts';
	import { areaRefresh } from '#lib/listings/area-refresh.svelte.ts';
	import { unseenLabel } from '#lib/changelog/pages.ts';
	import { whatsNew } from '#lib/changelog/seen.svelte.ts';
	import { GLIMPSE_AFTER_MS, glimpseOf, homeIdOf, type Glimpse } from '#lib/instant/glimpse.ts';
	import HomeGlimpse from '#lib/instant/HomeGlimpse.svelte';
	import { awaited, inMemory, pageOpened, reloadPage } from '#lib/instant/instant.ts';
	import { pageKey } from '#lib/instant/kept-pages.ts';
	import SetupNudge from '#lib/install/SetupNudge.svelte';
	import DraftSlip from '#lib/listings/DraftSlip.svelte';
	import InboxLink from '#lib/notifications/InboxLink.svelte';
	import { lateQueuesLabel } from '#lib/queues.ts';
	import { tabSeen } from '#lib/move-plan/tab-seen.svelte.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { COMPARE_PARAM } from '#lib/listings/compare.ts';
	import { rememberLandlordNames } from '#lib/listings/labels.ts';
	import { moreToCome, pageMoves, pageShown, watchTaps } from '#lib/motion/at-rest.ts';
	import { todayIn } from '#lib/queues.ts';
	import { dayAt, dayCopy, dropKeptDays } from '#lib/day-screen.ts';
	import { boxesAt, boxesCopy, dropOldBoxesCopies } from '#lib/moving-boxes.ts';
	import { pageMove, tabWay, type MoveBy, type MovePage } from '#lib/motion/page-transition.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import { newOnArrival } from '#lib/listings/acted-on.svelte.ts';
	import { homeTab } from '#lib/nav/home-tab.svelte.ts';
	import { lastPlaceAt, rememberLastPlace } from '#lib/nav/last-place.ts';
	import TabIcon from '#lib/nav/TabIcon.svelte';
	import {
		historyIndex,
		isStepUp,
		openedFrom,
		rememberLoaded,
		rememberOpened,
		trailTo,
		type Opener
	} from '#lib/nav/opened-from.ts';
	import {
		keepTabPlaces,
		readTabPlaces,
		rememberTabPlace,
		type TabPlace,
		type TabPlaces
	} from '#lib/nav/tab-places.ts';
	import {
		isStart,
		readBase,
		rememberBase,
		stepBack,
		stepsAbove,
		turnInto
	} from '#lib/nav/tab-stack.ts';
	import {
		homeTabFor,
		isHomePage,
		menuOf,
		TAB_ROUTE,
		tabOf as tabOfRoute,
		tabsShown,
		type Tab
	} from '#lib/nav/tabs.ts';
	import { hidesTabs, isTask, pageName, PHONE_SHELL, topBar } from '#lib/nav/top-bar.ts';
	import { saveFailure } from '#lib/optimistic/optimistic.svelte.ts';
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

	// Changelog entries the member has not seen, on any device, mark the Vi tab, until Nyheter is opened.
	$effect(() => whatsNew.follow(data.changelogAnchors, data.profile.changelog_seen));

	// Unread notifications, in the header and on the app's icon.
	$effect.pre(() =>
		unread.follow(data.unreadNotifications, data.dueToday, data.lateQueues, data.move)
	);

	let dueToday = $derived(browser ? unread.dueToday : data.dueToday);
	/** Said on Vi itself, so its tab has no mark for it there. */
	let lateQueues = $derived(
		page.route.id === TAB_ROUTE.us ? 0 : browser ? unread.lateQueues : data.lateQueues
	);
	/** The move there is a tab for (spec 7.19). */
	let move = $derived(browser ? unread.move : data.move);
	/** The member has stopped looking: Hitta and På gång are found under Vi. */
	let searchOver = $derived(!!move?.searchOver);
	/** What Vi answers for besides its own: what is due among the homes that have no tab. */
	let dueUnderUs = $derived(searchOver && page.route.id !== TAB_ROUTE.us ? dueToday : 0);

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

	// A tab nobody asked for is marked until it is opened.
	onMount(() => tabSeen.read(data.profile.id));

	onMount(() => {
		try {
			dropOldBoxesCopies(localStorage);
			dropKeptDays(localStorage, 'old', todayIn('Europe/Stockholm'));
		} catch {
			// Storage off: nothing is kept.
		}
	});

	const tabLabel: Record<Tab, () => string> = {
		move: () => m.nav_move(),
		find: () => m.nav_find(),
		ongoing: () => m.nav_ongoing(),
		us: () => m.nav_us()
	};

	let glimpse = $state.raw<Glimpse | null>(null);

	type Place = { url: URL; route: { id: string | null } } | null | undefined;
	/** Enough of a page's address to say which tab it is in. */
	type Address = {
		url: { searchParams: Pick<URLSearchParams, 'get'> };
		route: { id: string | null };
		params?: Record<string, string | undefined> | null;
	};

	/** The tab of an open home that no page of the app opened. Only a signed one has a plan. */
	const statusTab = () =>
		page.route.id?.startsWith('/(app)/listings/[id]/move')
			? 'ongoing'
			: homeTabFor((page.data as { status?: { status?: string } | null }).status?.status);
	const tabOf = (at: Address | null | undefined): Tab | null =>
		tabOfRoute(at?.route.id, {
			view: at?.url.searchParams.get('view'),
			// The move may be over while a home opened from it is still open.
			homeTab: (homeTab.now === 'move' && !move ? null : homeTab.now) ?? statusTab(),
			moving: !!move && at?.params?.id === move.id,
			searchOver
		});

	/** The feed changes its address without a navigation: `page.url` is then the old one. */
	const shownUrl = $derived(page.shallow?.url ?? page.url);
	const openTabNow = $derived(tabOf({ url: shownUrl, route: page.route, params: page.params }));
	// The tab the user is heading to. It lights up the moment it is tapped, so
	// the tap is answered before the next page's data arrives.
	const shownTab = $derived.by(() => {
		const next = navigating.to;
		if (!next) return openTabNow;
		// A tab that was left on a home opens there again.
		if (headingTo?.path === next.url.pathname) return headingTo.tab;
		// A home on its way opens in the tab that is open, its moving plan in Flytten.
		const tab = tabOf(next);
		return isHomePage(next.route.id) && tab !== 'move' ? openTabNow : tab;
	});

	// A phone's top bar: the page's title and the way back (src/lib/nav/top-bar.ts).
	const bar = $derived(
		glimpse
			? topBar('/(app)/listings/[id]', { listing: glimpse, tab: openTabNow, searchOver })
			: page.error
				? null
				: topBar(page.route.id, {
						...page.data,
						// Ticking off on moving day, and unpacking, lead back to the boxes too.
						box: ['box', 'day', 'unpack'].some((view) => page.url.searchParams.has(view)),
						unpacking: ['box', 'unpack'].every((view) => page.url.searchParams.has(view)),
						view: shownUrl.searchParams.get('view'),
						picking: shownUrl.searchParams.has(COMPARE_PARAM),
						tab: openTabNow,
						searchOver
					})
	);
	/** A tapped home whose page takes its time: what is known of it shows meanwhile. */
	let glimpseSoon: ReturnType<typeof setTimeout> | undefined;
	/** What shows of the home has an entry of its own in the history, so the phone's way back closes it. */
	let glimpseLaid = false;
	/** The home whose answer is here: it takes the place of that entry. */
	let arriving: string | null = null;

	function endGlimpse() {
		clearTimeout(glimpseSoon);
		glimpse = null;
		awaited.end();
	}

	function showGlimpse(to: URL, type: string) {
		endGlimpse();
		const id = phone.current && !inMemory(to) ? homeIdOf(to.pathname) : null;
		const home = id && glimpseOf(page.data, id);
		if (!home) return;
		awaited.expect(pageKey(to));
		glimpseSoon = setTimeout(() => {
			if (navigating.to?.url.pathname !== to.pathname) return;
			glimpse = home;
			glimpseLaid = type === 'link';
			if (glimpseLaid) {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the page that is open
				void pushState(shownUrl.pathname + shownUrl.search, page.state);
			}
			awaited.start(pageKey(to), glimpseLaid ? () => arrive(to) : null);
		}, GLIMPSE_AFTER_MS);
	}

	/** Steps off what was shown of the home, which SvelteKit takes for a way back, and opens its page. */
	async function arrive(to: URL) {
		arriving = to.pathname;
		await stepBack(1);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the link that was tapped
		void goto(to).finally(() => {
			arriving = null;
			if (!navigating.to) endGlimpse();
		});
	}

	// The page is there, or is not coming.
	$effect(() => {
		if (!navigating.to && !arriving) endGlimpse();
	});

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
		if (glimpse) {
			const name = pageName(page.route.id, page.data, shownUrl.searchParams) ?? bar?.back?.label;
			return name
				? { href: shownUrl.pathname + shownUrl.search, name, label: m.nav_back_to({ name }) }
				: null;
		}
		if (openedBy && bar?.back && !bar.back.within) {
			const { path, name } = openedBy;
			return {
				href: path,
				name,
				label: bar.back.cancels ? m.nav_cancel() : m.nav_back_to({ name })
			};
		}
		return bar?.back ? { ...bar.back, name: bar.back.label } : null;
	});
	/** The bar says where the arrow leads, while the page's own heading says what it is. */
	const namesParent = $derived(!!bar?.ownHeading && (!headingPassed || glimpse !== null));

	// On a phone each tab opens where the member left it (src/lib/nav/tab-places.ts).
	const phone = new MediaQuery(PHONE_SHELL, false);
	let places = $state.raw<TabPlaces>({});
	onMount(() => (places = readTabPlaces()));

	/** The page being left, for the arrow of the next one and for its own tab. */
	let left: {
		path: string;
		name: string | null;
		y: number;
		opener: Opener | null;
		tab: Tab | null;
	} | null = null;
	/** How far down to open the next page, and where its arrow leads, when it was open before. */
	let returning: { path: string; y: number; opener: Opener | null } | null = null;
	let lastIndex: number | null = null;
	/** What the page behind the one being left was opened from, and so on. */
	let leftBehind: Opener | null = null;
	/**
	 * The tab or arrow last tapped and the page it leads to. Another link may be
	 * tapped before that page has loaded: it counts only for its own page.
	 */
	let tapped: { type: 'tab' | 'arrow'; path: string } | null = null;
	/** The other tab that was tapped, lit while its page is on its way. */
	let headingTo = $state.raw<{ tab: Tab; path: string } | null>(null);
	/** What set off the navigation that is about to show its page. */
	let movedBy: MoveBy = { type: 'link' };

	/** The page is on this phone: the moving boxes, or moving day. */
	function keptOnPhone({ pathname }: URL): boolean {
		const boxes = boxesAt(pathname);
		const day = dayAt(pathname);
		try {
			if (day) return dayCopy(localStorage, day, todayIn('Europe/Stockholm')) !== null;
			return boxes !== null && boxesCopy(localStorage, boxes) !== null;
		} catch {
			// Storage off: nothing is kept.
			return false;
		}
	}

	const pathOf = (href: string) => new URL(href, location.href).pathname;

	function reopen(path: string, y: number, from: Opener | null, replace = false) {
		returning = { path: pathOf(path), y, opener: from };
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- a page that was open before
		void goto(path, { replaceState: replace });
	}

	/** The page to put at the start of the open tab's history, while the browser steps back to there. */
	let rebasing: { path: string; y: number; opener: Opener | null } | null = null;

	/** Opens a page in place of all that lies in the history, which only holds the open tab's pages (tab-stack.ts). */
	async function openAtBase(path: string, y: number, from: Opener | null) {
		const busy = rebasing !== null;
		// Tapped again before the first one was there: the last one counts.
		rebasing = { path, y, opener: from };
		if (busy) return;
		// Without a connection a page that is not in memory does not open, and nothing is to move.
		const opens = navigator.onLine || inMemory(new URL(path, location.href));
		const steps = opens ? stepsAbove(readBase(), historyIndex(), history.length) : null;
		await stepBack(steps ?? 0);
		const last = rebasing;
		rebasing = null;
		reopen(last.path, last.y, last.opener, steps !== null);
	}

	/**
	 * Puts the page that the arrow leads to behind the open one, where it was before
	 * its tab was left, so that the phone's own way back leads there too.
	 */
	function layBehind(from: Opener, index: number) {
		const here = location.pathname + location.search + location.hash;
		if (!turnInto(from.path)) return;
		rememberBase({ index, path: from.path });
		rememberOpened(from.behind ? { ...from.behind, steps: 0 } : null, index, from.path);
		const laid: Opener = { ...from, behind: null, steps: 1, laid: true };
		rememberOpened(laid, index + 1, here);
		opener = { ...laid, openPath: pathOf(here) };
		lastIndex = index + 1;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the page that is open
		void pushState(here, page.state);
	}

	/**
	 * Back to the page this one was opened from is a real step back, so a list
	 * is where the member left it. From a notification or a shared link there
	 * is no such page, and the arrow is a plain link.
	 */
	function goBack(event: MouseEvent) {
		if (!plainTap(event)) return;
		// The home's page has not come: the list is still there, under what was shown of it.
		if (glimpse) {
			event.preventDefault();
			if (glimpseLaid) return history.back();
			endGlimpse();
			const here = shownUrl.pathname + shownUrl.search;
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the page that is open
			return void goto(here, { replace: true, reset: false });
		}
		// Out of picking homes, as the phone's own way back.
		if (page.state.picking) {
			event.preventDefault();
			return history.back();
		}
		// A step within the page is a plain link.
		if (bar?.back?.within) return;
		const from = openedFrom();
		tapped = { type: 'arrow', path: pathOf(from?.path ?? back?.href ?? '/') };
		if (!from) {
			// Up to the tab's start, which is then all there is.
			if (
				phone.current &&
				back &&
				Object.values(TAB_ROUTE).some((route) => resolve(route) === back.href)
			) {
				event.preventDefault();
				void openAtBase(back.href, 0, null);
			}
			return;
		}
		event.preventDefault();
		if (from.steps > 0) history.go(-from.steps);
		// In its place: the browser's own way back then leads on, not into this page again.
		else reopen(from.path, from.y, null, true);
	}

	/** A tab opens where it was left; the open tab goes to its start, and from there to the top. */
	function openTab(event: MouseEvent, tab: Tab) {
		if (!plainTap(event)) return;
		tapped = { type: 'tab', path: pathOf(tabHref(tab)) };
		headingTo = { tab, path: tapped.path };
		if (!phone.current) return;
		const start = resolve(TAB_ROUTE[tab]);
		event.preventDefault();
		if (openTabNow !== tab) {
			const place = places[start];
			return void openAtBase(place?.path ?? start, place?.y ?? 0, place?.opener ?? null);
		}
		// A home on its way from the tab's start: the list is still there, where it was.
		if (glimpse && glimpseLaid && isStart(shownUrl.pathname + shownUrl.search, start))
			return history.back();
		// While another page is on its way, the open tab leads back here instead.
		if (navigating.to || moreToCome() || location.pathname + location.search !== start) {
			const base = readBase();
			const steps = stepsAbove(base, historyIndex(), history.length);
			// A real step back, so the list is where the member left it.
			if (base && steps && !navigating.to && !rebasing && isStart(base.path, start))
				return history.go(-steps);
			return void openAtBase(start, 0, null);
		}
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
	}

	function tabHref(tab: Tab): string {
		const start = resolve(TAB_ROUTE[tab]);
		const place: TabPlace | undefined = phone.current ? places[start] : undefined;
		return place && openTabNow !== tab ? place.path : start;
	}

	// To change tab, this runs for the step back to the base and not for the page that
	// takes its place: SvelteKit sees the two as one navigation.
	beforeNavigate(({ willUnload, from, to, type, cancel }) => {
		if (willUnload) return;
		// Without a connection only what is in memory can open: the page stays, and
		// says so, rather than being replaced by the error page (spec 9).
		if (
			!rebasing &&
			!arriving &&
			!navigator.onLine &&
			to &&
			!inMemory(to.url) &&
			(to.url.pathname !== from?.url.pathname || to.route.id === TAB_ROUTE.find)
		) {
			cancel();
			returning = null;
			tapped = null;
			// Moving day and the boxes are kept on the phone during the move, for a page load of their own.
			if (keptOnPhone(to.url)) return void location.assign(to.url);
			saveFailure.show(m.offline_not_opened());
			return;
		}
		const arrives = arriving && (type === 'popstate' || arriving === to?.url.pathname);
		if (to && !rebasing && !arrives) showGlimpse(to.url, type);
		// Before the home shows, so that no other tab is lit on the way in.
		if (!rebasing && isHomePage(to?.route.id) && !isHomePage(page.route.id))
			homeTab.now = openTabNow;
		const { pathname, search, searchParams } = shownUrl;
		const trail = lastIndex === null ? null : trailTo(lastIndex, pathname);
		leftBehind = trail?.behind ?? null;
		left = page.error
			? null
			: {
					path: pathname + search,
					name: pageName(page.route.id, page.data, searchParams),
					y: scrollY,
					opener: opener?.openPath === pathname ? opener : null,
					tab: openTabNow
				};
	});

	/** What the arrow of a page that was just opened leads to. */
	function openerOf(
		to: { url: URL; route: { id: string | null } },
		type: string,
		leftRoute: string | null | undefined
	): Opener | null {
		if (type !== 'link' || movedBy.type !== 'link' || !left?.name) return null;
		const { path, name, y, opener: behind, tab } = left;
		const menu = menuOf(to.route.id, phone.current);
		// On to another entry of the section menu: the arrow still leads out of it.
		if (menu && menu === menuOf(leftRoute, phone.current))
			return behind && { ...behind, steps: behind.steps && behind.steps + 1 };
		if (!topBar(to.route.id, { searchOver })?.back || isStepUp(path, to.url.pathname)) return null;
		return { path, name, y, steps: 1, tab };
	}

	/** Keeps where the new page was opened from, and the place in the tab that was left. */
	function keepTrail(
		from: { url: URL; route: { id: string | null } } | null,
		to: { url: URL; route: { id: string | null } },
		type: string
	) {
		const index = historyIndex();
		if (type === 'enter') {
			const routeOf = (path: string) => `/(app)${path === '/' ? '' : path}`;
			rememberLoaded(
				(path) => pageName(routeOf(path), {}, new URLSearchParams()),
				(path) => tabOfRoute(routeOf(path))
			);
			resume(to.url);
		} else if (returning?.path === to.url.pathname) {
			rememberOpened(returning.opener);
			scrollTo(0, returning.y);
		} else if (type === 'goto' && index === lastIndex && isTask(from?.route.id ?? null)) {
			// The home that was added, in the form's place.
			rememberOpened(left?.opener ?? null);
		} else if (
			type !== 'popstate' &&
			index !== lastIndex &&
			from?.url.pathname !== to.url.pathname
		) {
			rememberOpened(openerOf(to, type, from?.route.id));
		}
		returning = null;
		const before = lastIndex;
		lastIndex = index;
		keepBase(index, before, to.url, type);

		const now = openedFrom();
		opener = now && { ...now, openPath: to.url.pathname };
		// Hitta starts over once the member has been anywhere but in it or in a home.
		if (to.route.id !== TAB_ROUTE.find && !isHomePage(to.route.id)) newOnArrival.clear();
		if (!isHomePage(to.route.id)) homeTab.now = null;
		// Between a home and its own pages the tab stays.
		else if (now?.tab) homeTab.now = now.tab;
		else if (!isHomePage(from?.route.id)) homeTab.now = statusTab();

		// Not a page opened from another tab: it was on top of that one, and is not where this tab was.
		const tab = left?.tab;
		if (left && tab && (left.opener?.tab ?? tab) === tab && tabOf(to) !== tab) {
			const { path, y, opener: behind } = left;
			const trail = behind && { ...behind, behind: leftBehind };
			places = rememberTabPlace(places, resolve(TAB_ROUTE[tab]), { path, y, opener: trail });
		}

		if (type === 'popstate' && left?.opener?.laid && pathOf(left.opener.path) === to.url.pathname)
			scrollTo(0, left.opener.y);
		if (phone.current && now?.steps === 0 && index !== null && index === readBase()?.index) {
			if (type !== 'enter') layBehind(now, index);
			// An iPhone's way back skips a page that was put there without a touch.
			else
				addEventListener(
					'touchend',
					() => {
						const from = openedFrom();
						if (historyIndex() === index && from?.steps === 0) layBehind(from, index);
					},
					{ once: true, capture: true }
				);
		}
	}

	/** The phone had closed the app, which started again on the page the member was on. */
	function resume({ pathname, search }: URL) {
		const last = readBase() ? null : lastPlaceAt(pathname + search);
		if (!last) return;
		rememberOpened(last.opener && { ...last.opener, steps: 0 });
		places = keepTabPlaces(last.tabs);
		scrollTo(0, last.y);
	}

	onMount(() => {
		const leave = () => {
			if (document.visibilityState !== 'hidden' || page.error) return;
			const index = historyIndex();
			const { pathname, search } = location;
			void rememberLastPlace({
				path: pathname + search,
				y: scrollY,
				opener: index === null ? null : trailTo(index, pathname),
				tabs: places
			});
		};
		document.addEventListener('visibilitychange', leave);
		return () => document.removeEventListener('visibilitychange', leave);
	});

	/** Where the open tab's history starts, and with which page. */
	function keepBase(index: number | null, before: number | null, to: URL, type: string) {
		if (index === null) return;
		const base = readBase();
		const isNew =
			index === base?.index ||
			(type === 'enter' && stepsAbove(base, index, history.length) === null);
		if (isNew) rememberBase({ index, path: to.pathname + to.search });
		// The feed changes its address without a navigation: as it was when it was left.
		else if (base && before === base.index && left) rememberBase({ ...base, path: left.path });
	}

	/** A page as the transitions see it: which page it lies under, and which it was opened from. */
	const movePage = (at: Place): MovePage | null => {
		if (!at) return null;
		const parent = topBar(at.route.id, { tab: tabOf(at), searchOver })?.back;
		return {
			routeId: at.route.id,
			path: at.url.pathname,
			parent: parent ? pathOf(parent.href) : null,
			opener: opener?.openPath === at.url.pathname ? pathOf(opener.path) : null,
			menu: menuOf(at.route.id, phone.current),
			task: phone.current && isTask(at.route.id)
		};
	};

	function whatMoved(navigation: Parameters<Parameters<typeof onNavigate>[0]>[0]): MoveBy {
		const { to, type } = navigation;
		if (tapped && tapped.path === to?.url.pathname) return { type: tapped.type };
		if (type === 'popstate') {
			const back = navigation.delta < 0;
			// The entry stepped to is the open one already.
			const entry = back ? openedBy : openedFrom();
			// A page that its tab opened again has the tab before it behind it.
			if (back && entry?.steps === 0) return { type: 'tab' };
			return { type: 'history', steps: navigation.delta };
		}
		return { type: 'link' };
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

	// The reception is back: no need to ask the member to try again.
	onMount(() => {
		const online = () => {
			if (awaited.wait === 'failed') awaited.again();
		};
		addEventListener('online', online);
		return () => removeEventListener('online', online);
	});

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
		// What was known of the home slid in already; the rest comes in its place.
		if (glimpse) return;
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
		// Within a section menu it holds still; otherwise it belongs to the page.
		const menu = menuOf(navigation.from?.route.id, phone.current);
		root.toggleAttribute(
			'data-same-menu',
			menu !== null && menu === menuOf(navigation.to?.route.id, phone.current)
		);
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
				root.removeAttribute('data-same-menu');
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
		headingTo = null;
		if (!to) return;
		keepTrail(from, to, arriving === to.url.pathname ? 'link' : type);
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
			void shownTab;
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
	{#each tabsShown(!!move, searchOver) as tab (tab)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in tabHref() -->
		<a
			href={tabHref(tab)}
			data-tab={tab}
			aria-current={openTabNow === tab ? 'page' : undefined}
			data-active={shownTab === tab || undefined}
			onclick={(event) => openTab(event, tab)}
		>
			<TabIcon name={tab} />
			{tabLabel[tab]()}
			{#if tab === 'us' && lateQueues + whatsNew.count + dueUnderUs > 0}
				<span class="tab-new" aria-hidden="true"></span>
				<span class="visually-hidden">
					{#if lateQueues > 0}{lateQueuesLabel(lateQueues)}{/if}
					{#if whatsNew.count > 0}{unseenLabel(whatsNew.count)}{/if}
					{#if dueUnderUs > 0}{m.ongoing_due_today({ count: dueUnderUs })}{/if}
				</span>
			{:else if tab === 'ongoing' && dueToday > 0 && page.route.id !== TAB_ROUTE.ongoing}
				<span class="tab-new" aria-hidden="true"></span>
				<span class="visually-hidden">{m.ongoing_due_today({ count: dueToday })}</span>
			{:else if tab === 'move' && move && (move.due + move.late > 0 || tabSeen.isNew(move.id)) && page.route.id !== TAB_ROUTE.move}
				<span class="tab-new" aria-hidden="true"></span>
				<span class="visually-hidden">
					{#if tabSeen.isNew(move.id)}{m.move_tab_new()}{/if}
					{#if move.late > 0}{m.move_slip_late({ count: move.late })}{/if}
					{#if move.due > 0}{m.ongoing_due_today({ count: move.due })}{/if}
				</span>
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
				{#if bar?.back?.cancels}
					<span class="bar-cancel">{m.nav_cancel()}</span>
				{:else}
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
						<path d="M19.5 12H5M11 5.5 4.5 12l6.5 6.5" />
					</svg>
				{/if}
				{#if namesParent}<span>{back.name}</span>{/if}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{:else if bar}
			<!-- Only a mark: the Hitta tab leads home. Its window still lights up. -->
			<span class="bar-mark"><HouseKey lit={glow.lit} /></span>
		{/if}
		<a
			href={searchOver ? resolve('/(app)/move') : resolve('/(app)')}
			class="brand"
			class:gives-way={bar}
		>
			<HouseKey lit={glow.lit} /><span class="brand-name">{m.app_name()}</span>
		</a>
		{#if bar && !namesParent}
			<!-- The page's heading says the same to a screen reader. -->
			<span class="bar-title" aria-hidden="true">{bar.title}</span>
		{/if}
		<div class="bar-end">
			{#if !glimpse && page.route.id === '/(app)' && openTabNow === 'find' && !shownUrl.searchParams.has('view') && !page.error}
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
	inert={glimpse !== null}
	{@attach headingWatch}
>
	<!-- Offers the next setup step for this device on the feed only, not on every page. -->
	{#if page.route.id === '/(app)'}<SetupNudge />{/if}
	{@render children()}
</main>
{#if glimpse}<HomeGlimpse home={glimpse} wait={awaited.wait} onretry={() => awaited.again()} />{/if}

<nav
	class="tab-bar"
	aria-label={m.nav_label()}
	data-sveltekit-preload-code="eager"
	hidden={hidesTabs(page.route.id)}
	{@attach travellingMark}
>
	{@render tabs()}
</nav>

<DraftSlip />
<FailureSlip />
