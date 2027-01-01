// Caches the app's built files and static assets so the installed PWA opens
// quickly. Pages and data always come from the network, because they are
// personal and must stay behind login. The exceptions are two prerendered pages:
// /offline, shown when a navigation fails for lack of a connection, and /slow,
// when it has had no answer for a while, and a start page with only the app's
// key on it, while the first page is on its way (start-page.ts). At the moving boxes' address both show the
// boxes this phone has kept, and at moving day's its times (NoPage.svelte), which are not in any cache here. It also shows push alerts (spec 7.4).

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as sw } from '$app/service-worker';
import { lastPath } from '#lib/nav/last-place.ts';
import { LatePage, mayBeSlow } from '#lib/no-page/late-page.ts';
import { isStarting, startPage } from '#lib/no-page/start-page.ts';
import { showAppBadge } from '#lib/notifications/app-badge.ts';

const CACHE = `flyttapp-${version}`;
const OFFLINE = '/offline';
const SLOW = '/slow';
// The public settings every page's script asks for before it starts, made by the
// server and so in neither list below. Without them the two pages are dead.
const SETTINGS = '/_app/env.js';
/** How long they may take: /slow needs them on the very connection that is slow. */
const SETTINGS_WAIT_MS = 1_000;
// Not the startup pictures: iPhone reads its own one when the app is installed.
// Nor the shortcuts, which are fetched once, by whoever sets one up.
const ASSETS = new Set(
	[...immutable, ...assets]
		.map((file) => `/${file.path.replace(/^\//, '')}`)
		.filter((path) => !path.startsWith('/startup/') && !path.startsWith('/shortcuts/'))
);

/** This version's files, and older versions' built files, whose names never change meaning. */
const isAsset = (pathname: string) =>
	ASSETS.has(pathname) || pathname.startsWith('/_app/immutable/');

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...ASSETS, OFFLINE, SLOW, SETTINGS]))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => {
				// The version before stays: an app window still open from before the
				// release fetches the rest of its code from there.
				const old = keys.filter((key) => key.startsWith('flyttapp-') && key !== CACHE);
				return Promise.all(old.slice(0, -1).map((key) => caches.delete(key)));
			})
			// Asks for a page while the service worker is still starting, instead of after.
			.then(() => sw.registration.navigationPreload?.enable())
			.then(() => sw.clients.claim())
	);
});

/** One of this version's own files, for when the network has no answer. */
async function kept(path: string): Promise<Response> {
	const cache = await caches.open(CACHE);
	return (await cache.match(path)) ?? Response.error();
}

const latePage = new LatePage<Response>();
/** When a tapped notification opened the app, which then starts where that leads. */
let openedByPush = -Infinity;

sw.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;
	const url = new URL(event.request.url);

	// Network first. Only a failed fetch (no connection) gets the offline page,
	// and only one without an answer the slow one; a 404 or 500 response is
	// passed on as it is.
	if (event.request.mode === 'navigate') {
		const ask = (again = false) => {
			const asked = again
				? // Past the browser's cache, where it would queue behind the request
					// for the same address that is still waiting.
					fetch(new Request(event.request, { cache: 'no-store' }))
				: (event.preloadResponse as Promise<Response | undefined>).then(
						(preloaded) => preloaded ?? fetch(event.request)
					);
			// The browser drops the request when another page is shown in its place,
			// unless it is told that someone still waits for it.
			event.waitUntil(
				asked.then(
					() => undefined,
					() => undefined
				)
			);
			return asked;
		};
		const answer = async () => {
			if (!mayBeSlow(url.pathname)) return ask();
			const starting = await isStarting(sw.clients);
			// Closed by the phone a while ago: on with the page the member was on.
			if (starting && url.pathname === '/' && !url.search && Date.now() - openedByPush > 10_000) {
				const last = await lastPath();
				if (last) {
					// The first page is on its way already, and is not needed.
					event.waitUntil(event.preloadResponse.catch(() => undefined));
					return startPage(last);
				}
			}
			const response = await latePage.within(event.request.url, ask, starting);
			return response ?? (starting ? startPage() : kept(SLOW));
		};
		event.respondWith(answer().catch(() => kept(OFFLINE)));
		return;
	}

	if (url.origin !== sw.location.origin) return;

	// From the network as long as it answers, so that they are never old.
	if (url.pathname === SETTINGS) {
		const waited = new Promise<null>((resolve) => {
			setTimeout(() => resolve(null), SETTINGS_WAIT_MS);
		});
		event.respondWith(
			Promise.race([fetch(event.request), waited]).then(
				(response) => response ?? kept(SETTINGS),
				() => kept(SETTINGS)
			)
		);
		return;
	}

	if (!isAsset(url.pathname)) return;

	event.respondWith(
		caches
			.open(CACHE)
			// The files have one version each, whatever headers they were asked for with.
			.then((cache) => cache.match(event.request, { ignoreVary: true }))
			// A file of the version before, or one the cache lost.
			.then((cached) => cached ?? caches.match(event.request, { ignoreVary: true }))
			.then((cached) => cached ?? fetch(event.request))
	);
});

// /slow and the start page ask to be told when the page they stand in for has come (or failed).
sw.addEventListener('message', (event) => {
	const { type, url } = (event.data ?? {}) as { type?: string; url?: string };
	const port = event.ports[0];
	if (type !== 'page-awaited' || !url || !port) return;
	event.waitUntil(latePage.settled(url).then(() => port.postMessage('settled')));
});

type PushPayload = {
	title: string;
	body: string;
	url: string;
	tag: string;
	renotify?: boolean;
	unread?: number;
};

function readPayload(event: PushEvent): PushPayload | null {
	try {
		const data = event.data?.json() as Partial<PushPayload> | undefined;
		if (!data?.title) return null;
		return {
			title: data.title,
			body: data.body ?? '',
			// Only paths inside the app.
			url: typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? data.url : '/',
			tag: data.tag ?? 'flyttapp',
			renotify: data.renotify === true,
			unread: Number.isInteger(data.unread) ? data.unread : undefined
		};
	} catch {
		return null;
	}
}

// Browsers (Safari in particular) require a notification for every push.
sw.addEventListener('push', (event) => {
	const payload: PushPayload = readPayload(event) ?? {
		title: 'Flyttapp',
		body: '',
		url: '/',
		tag: 'flyttapp'
	};
	event.waitUntil(
		Promise.all([
			sw.registration.showNotification(payload.title, {
				body: payload.body,
				tag: payload.tag,
				// Not in TypeScript's NotificationOptions yet.
				...({ renotify: payload.renotify === true } as NotificationOptions),
				icon: '/icons/icon-192.png',
				// Android draws the badge from its alpha channel only: a white ticket on transparent.
				badge: '/icons/badge-96.png',
				data: { url: payload.url }
			}),
			// The number on the app's icon. A test notification has none and leaves it.
			payload.unread === undefined ? null : showAppBadge(payload.unread, sw.navigator)
		])
	);
});

/**
 * A tapped notification is opened, whichever page it leads to: the count goes
 * down here, on the icon and in the open windows.
 */
async function markOpened(url: string): Promise<void> {
	try {
		const response = await fetch('/api/notifications/open', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ url })
		});
		if (!response.ok) return;
		const { unread } = (await response.json()) as { unread: number | null };
		if (unread !== null) await showAppBadge(unread, sw.navigator);
		const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
		for (const client of windows) client.postMessage({ type: 'notifications-opened' });
	} catch {
		// Offline or signed out: it stays unread until the list is seen.
	}
}

/** Asks an open window to show the page itself; false when it does not answer. */
function askToShow(client: Client, url: string): Promise<boolean> {
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		const timer = setTimeout(() => resolve(false), 1000);
		channel.port1.onmessage = () => {
			clearTimeout(timer);
			resolve(true);
		};
		client.postMessage({ type: 'notification-tapped', url }, [channel.port2]);
	});
}

// Opens the listing, reusing an open app window when there is one.
sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const path = (event.notification.data as { url?: string } | null)?.url ?? '/';
	const target = new URL(path, sw.location.origin).href;
	const opened = sw.clients
		.matchAll({ type: 'window', includeUncontrolled: true })
		.then(async (windows) => {
			const open = windows.find((client) => new URL(client.url).origin === sw.location.origin);
			if (open) {
				await open.focus();
				// The app moves there itself, which keeps what is being written. A
				// page outside it (signing in) does not answer and is loaded.
				if (await askToShow(open, path)) return;
				return open.navigate(target).then(() => undefined);
			}
			openedByPush = Date.now();
			return sw.clients.openWindow(target).then(() => undefined);
		});
	event.waitUntil(Promise.all([opened, markOpened(path)]));
});

type SubscriptionChangeEvent = ExtendableEvent & {
	oldSubscription?: PushSubscription | null;
	newSubscription?: PushSubscription | null;
};

// The push service can renew a subscription on its own (Firefox, and Chrome
// after a key change). Saves the new one so alerts keep arriving; the old
// endpoint is removed the next time sending to it fails.
sw.addEventListener('pushsubscriptionchange', (event) => {
	const change = event as SubscriptionChangeEvent;
	change.waitUntil(
		(async () => {
			const subscription =
				change.newSubscription ??
				(change.oldSubscription
					? await sw.registration.pushManager.subscribe(change.oldSubscription.options)
					: null);
			if (!subscription) return;
			await fetch('/api/push-subscription', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(subscription.toJSON())
			});
		})()
	);
});
