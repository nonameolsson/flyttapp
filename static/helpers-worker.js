// Shows the page for moving helpers again without reception (spec 7.19), from the
// copy that the page keeps (src/lib/helpers/copy.ts, which has the same name, header
// and time limit). Kept apart from the app's own service worker, which would download
// the whole app on a helper's phone. It only reads: the page decides what is kept.
const CACHE = 'helpers-copy';
const KEPT_AT = 'x-kept-at';
const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
/** How long the network gets when there is a copy: a weak signal can hang. */
const WAIT_MS = 6_000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** The kept answer for an address, unless what the page last heard is too old. */
async function copyOf(pathname) {
	const page = pathname.replace(/\/now$/, '');
	const cache = await caches.open(CACHE);
	const latest = await cache.match(`${page}/now`);
	if (!latest) return undefined;
	const age = Date.now() - Date.parse(latest.headers.get(KEPT_AT) ?? '');
	if (!(age < MAX_AGE_MS)) {
		await caches.delete(CACHE);
		return undefined;
	}
	return pathname === page ? cache.match(page) : latest;
}

/** From the network, or the copy when it does not answer. */
async function networkFirst(request, pathname) {
	const copy = await copyOf(pathname);
	const asked = fetch(request);
	if (!copy) return asked;
	const waited = new Promise((resolve) => setTimeout(() => resolve(copy), WAIT_MS));
	return Promise.race([asked.catch(() => copy), waited]);
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const { origin, pathname } = new URL(request.url);
	if (request.method !== 'GET' || origin !== self.location.origin) return;

	if (/^\/helpers\/[^/]+\/now$/.test(pathname)) {
		event.respondWith(networkFirst(request, pathname));
	} else if (request.mode === 'navigate' && /^\/helpers\/[^/]+$/.test(pathname)) {
		event.respondWith(networkFirst(request, pathname));
	} else if (/^\/(?:_app\/immutable|fonts)\//.test(pathname)) {
		// A built file never changes, nor does a font, so the kept one is as good as the server's.
		event.respondWith(
			caches.match(request.url, { ignoreVary: true }).then((kept) => kept ?? fetch(request))
		);
	} else if (pathname.startsWith('/_app/')) {
		event.respondWith(
			fetch(request).catch(
				async () => (await caches.match(request.url, { ignoreVary: true })) ?? Response.error()
			)
		);
	}
});
