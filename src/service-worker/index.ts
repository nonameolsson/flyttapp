// Caches the app's built files and static assets so the installed PWA opens
// quickly. Pages and data always come from the network, because they are
// personal and must stay behind login. The one exception is the prerendered
// offline page, shown when a navigation fails for lack of a connection. It also
// shows push alerts (spec 7.4).

import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self as sw } from '$app/service-worker';

const CACHE = `flyttapp-${version}`;
const OFFLINE = '/offline';
const ASSETS = new Set([...immutable, ...assets].map((file) => `/${file.path.replace(/^\//, '')}`));

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...ASSETS, OFFLINE]))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
			)
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;

	// Network first. Only a failed fetch (no connection) gets the offline page;
	// a 404 or 500 response is passed on as it is.
	if (event.request.mode === 'navigate') {
		event.respondWith(
			fetch(event.request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error())
		);
		return;
	}

	const url = new URL(event.request.url);
	if (url.origin !== sw.location.origin || !ASSETS.has(url.pathname)) return;

	event.respondWith(caches.match(event.request).then((cached) => cached ?? fetch(event.request)));
});

type PushPayload = { title: string; body: string; url: string; tag: string };

function readPayload(event: PushEvent): PushPayload | null {
	try {
		const data = event.data?.json() as Partial<PushPayload> | undefined;
		if (!data?.title) return null;
		return {
			title: data.title,
			body: data.body ?? '',
			// Only paths inside the app.
			url: typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? data.url : '/',
			tag: data.tag ?? 'flyttapp'
		};
	} catch {
		return null;
	}
}

// Browsers (Safari in particular) require a notification for every push.
sw.addEventListener('push', (event) => {
	const payload = readPayload(event) ?? { title: 'Flyttapp', body: '', url: '/', tag: 'flyttapp' };
	event.waitUntil(
		sw.registration.showNotification(payload.title, {
			body: payload.body,
			tag: payload.tag,
			icon: '/icons/icon-192.png',
			// Android draws the badge from its alpha channel only: a white ticket on transparent.
			badge: '/icons/badge-96.png',
			data: { url: payload.url }
		})
	);
});

// Opens the listing, reusing an open app window when there is one.
sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const path = (event.notification.data as { url?: string } | null)?.url ?? '/';
	const target = new URL(path, sw.location.origin).href;
	event.waitUntil(
		sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
			const open = windows.find((client) => new URL(client.url).origin === sw.location.origin);
			if (open) {
				await open.focus();
				return open.navigate(target).then(() => undefined);
			}
			return sw.clients.openWindow(target).then(() => undefined);
		})
	);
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
