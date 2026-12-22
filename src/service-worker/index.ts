// Caches the app's built files and static assets so the installed PWA opens
// quickly. Pages and data always come from the network, because they are
// personal and must stay behind login. The one exception is the prerendered
// offline page, shown when a navigation fails for lack of a connection. It also
// shows push alerts (spec 7.4).

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as sw } from '$app/service-worker';
import { showAppBadge } from '#lib/notifications/app-badge.ts';

const CACHE = `flyttapp-${version}`;
const OFFLINE = '/offline';
// The public settings every page's script asks for before it starts, made by the
// server and so in neither list below. Without them the offline page is dead.
const SETTINGS = '/_app/env.js';
// Not the startup pictures: iPhone reads its own one when the app is installed.
const ASSETS = new Set(
	[...immutable, ...assets]
		.map((file) => `/${file.path.replace(/^\//, '')}`)
		.filter((path) => !path.startsWith('/startup/'))
);

/** This version's files, and older versions' built files, whose names never change meaning. */
const isAsset = (pathname: string) =>
	ASSETS.has(pathname) || pathname.startsWith('/_app/immutable/');

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...ASSETS, OFFLINE, SETTINGS]))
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

sw.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;

	// Network first. Only a failed fetch (no connection) gets the offline page;
	// a 404 or 500 response is passed on as it is.
	if (event.request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					const preloaded = (await event.preloadResponse) as Response | undefined;
					return preloaded ?? (await fetch(event.request));
				} catch {
					const cache = await caches.open(CACHE);
					return (await cache.match(OFFLINE)) ?? Response.error();
				}
			})()
		);
		return;
	}

	const url = new URL(event.request.url);
	if (url.origin !== sw.location.origin) return;

	// From the network as long as there is one, so that they are never old.
	if (url.pathname === SETTINGS) {
		event.respondWith(
			fetch(event.request).catch(async () => {
				const cache = await caches.open(CACHE);
				return (await cache.match(SETTINGS)) ?? Response.error();
			})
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
