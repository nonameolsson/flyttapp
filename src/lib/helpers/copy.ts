/**
 * The helpers' page kept on the helper's phone, so that it opens again in a cellar
 * without reception (spec 7.19). `static/helpers-worker.js` shows it, for at most
 * two days after the phone last heard from the server. One link is kept at a time,
 * and nothing once the server has said that the link has ended.
 */
export const COPY_CACHE = 'helpers-copy';
export const KEPT_AT = 'x-kept-at';
export const COPY_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;
/** Tells the server that the copy is being made, which is no new view of the page. */
export const COPY_HEADER = 'x-helpers-copy';

const usable = () => 'caches' in globalThis && 'serviceWorker' in navigator;

/** The page's own files among addresses it has loaded and those its HTML names. */
export function filesOf(html: string, loaded: readonly string[], origin: string): string[] {
	const named = html.match(/\/_app\/[\w./-]+\.(?:js|css|woff2)/g) ?? [];
	const paths = loaded
		.map((address) => new URL(address, origin))
		.filter((url) => url.origin === origin && /^\/(?:_app|fonts)\//.test(url.pathname))
		.map(({ pathname }) => pathname);
	return [...new Set([...named, ...paths])];
}

/** What the server last said. */
const answer = (body: unknown, at: Date) =>
	new Response(JSON.stringify(body), {
		headers: { 'content-type': 'application/json', [KEPT_AT]: at.toISOString() }
	});

/** Keeps the page and its files, in place of any kept before. */
export async function keepCopy(path: string, link: unknown, at: Date): Promise<void> {
	if (!usable()) return;
	await navigator.serviceWorker.register('/helpers-worker.js', { scope: '/helpers/' });
	// The page's fonts are among its files once they have come.
	await document.fonts.ready;
	// Without the box of a scanned label, which the address says when the page opens.
	const page = await fetch(path, { headers: { [COPY_HEADER]: '1' } });
	if (!page.ok) return;
	const html = await page.text();
	const loaded = performance.getEntriesByType('resource').map(({ name }) => name);
	const files = filesOf(html, loaded, location.origin);

	const cache = await caches.open(COPY_CACHE);
	const missing = [];
	for (const file of files) if (!(await cache.match(file))) missing.push(file);
	await cache.addAll(missing);
	await cache.put(
		path,
		new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
	);
	// Last, as the copy counts from when this is there.
	await cache.put(`${path}/now`, answer(link, at));
	const kept = new Set([...files, path, `${path}/now`]);
	for (const request of await cache.keys()) {
		if (!kept.has(new URL(request.url).pathname)) await cache.delete(request);
	}
}

/** What the server has said since; only for a page that is kept. */
export async function renewCopy(path: string, link: unknown, at: Date): Promise<void> {
	if (!usable()) return;
	const cache = await caches.open(COPY_CACHE);
	if (await cache.match(path)) await cache.put(`${path}/now`, answer(link, at));
}

/** The link has ended: nothing of it stays on the phone. */
export async function dropCopy(): Promise<void> {
	if (usable()) await caches.delete(COPY_CACHE);
}
