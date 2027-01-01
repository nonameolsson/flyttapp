import { SHELL_COLORS } from '../theme/theme.ts';
import { SLOW_AFTER_MS } from './late-page.ts';

// The start page (spec 9, Splash screen): what the app on an iPhone's home screen
// shows from the tap until its first page has come. iPhone's own splash picture
// (src/lib/install/startup-images.ts) is only read when the app is added to the
// home screen and is gone as soon as the web view opens, so without this page a
// slow first page is a wait in front of a blank colour. It is the same picture in
// the same place, so that the one turns into the other unseen.

/** Where the app's window says that it is an iPhone's home screen app: the service worker cannot see that itself. */
const WINDOW_CACHE = 'app-window';
const HOME_SCREEN = '/home-screen';

/** Called by every page. Only iPhone and iPad have `standalone`; Android shows its own splash all the way. */
export async function rememberHomeScreen(): Promise<void> {
	if ((navigator as Navigator & { standalone?: boolean }).standalone !== true) return;
	try {
		const cache = await caches.open(WINDOW_CACHE);
		if (!(await cache.match(HOME_SCREEN))) await cache.put(HOME_SCREEN, new Response());
	} catch {
		// Storage full or off: the app starts as it did before.
	}
}

/** The part of the service worker's `clients` that is used. */
type Windows = {
	matchAll(options: { type: 'window'; includeUncontrolled: true }): Promise<readonly unknown[]>;
};

/** In the service worker: whether the app was just opened from the home screen, with nothing on the screen yet. */
export async function isStarting(clients: Windows): Promise<boolean> {
	try {
		const [marked, windows] = await Promise.all([
			caches.match(HOME_SCREEN, { cacheName: WINDOW_CACHE }),
			clients.matchAll({ type: 'window', includeUncontrolled: true })
		]);
		return marked !== undefined && windows.length === 0;
	} catch {
		return false;
	}
}

const { light, dark } = SHELL_COLORS.lamp;

// The key's measures are those of scripts/startup-images/build.mjs. The picture is
// placed from the bottom of the screen, since the page starts under the status bar.
const HTML = `<!doctype html>
<html lang="sv">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="${light}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${dark}" media="(prefers-color-scheme: dark)">
<title>Flyttapp</title>
<style>
html { height: 100%; background: ${light}; color-scheme: light dark; }
body { margin: 0; overflow: hidden; }
h1 { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
div { position: fixed; right: 0; bottom: calc(var(--middle, 50vh) - 52.86px); left: 0; border-bottom: 4px solid #e0a43c; }
svg { display: block; width: 152px; height: 97.7px; margin: 0 auto 28px; }
.lamp { animation: glow 2.4s ease-in-out 1s infinite; }
@keyframes glow { 50% { opacity: 0.35; } }
@media (prefers-color-scheme: dark) { html { background: ${dark}; } }
@media (prefers-reduced-motion: reduce) { .lamp { animation: none; } }
</style>
<script>
(function () {
	var upright = matchMedia('(orientation: portrait)').matches;
	var tall = Math[upright ? 'max' : 'min'](screen.width, screen.height);
	document.documentElement.style.setProperty('--middle', tall / 2 + 'px');
	var elsewhere = __ELSEWHERE__;
	if (elsewhere) return location.replace(elsewhere);
	var opened = false;
	function open() {
		if (opened) return;
		opened = true;
		location.reload();
	}
	var channel = new MessageChannel();
	channel.port1.onmessage = open;
	var worker = navigator.serviceWorker && navigator.serviceWorker.controller;
	if (worker) worker.postMessage({ type: 'page-awaited', url: location.href }, [channel.port2]);
	setTimeout(open, ${SLOW_AFTER_MS});
})();
</script>
</head>
<body>
<h1>Flyttapp</h1>
<div><svg viewBox="0 0 28 18" aria-hidden="true">
<path d="M1.5 8.5 7.5 3l6 5.5V16h-12z" fill="none" stroke="#fbf3e6" stroke-width="1.8" stroke-linejoin="round"/>
<path d="M13.5 10.6h14v1.8h-14zM22.5 12h1.8v3.5h-1.8zM25.7 12h1.8v2.5h-1.8z" fill="#fbf3e6"/>
<path d="M4.8 8.6h5.4v4.8H4.8z" fill="#fbf3e6"/>
<path class="lamp" d="M6 9.8h3v2.4H6z" fill="#f2b84b"/>
</svg></div>
</body>
</html>`;

/**
 * Holds nothing personal and no words, and needs no other file. `elsewhere`: it
 * opens that page instead, and stands in front of it until it has come. A redirect
 * would do, but in Chromium it left a page that came after the start page empty.
 */
export const startPage = (elsewhere: string | null = null): Response =>
	new Response(
		// A function, so that no "$&" in the address is filled in; "<" could end the script.
		HTML.replace('__ELSEWHERE__', () => JSON.stringify(elsewhere).replaceAll('<', '\\u003c')),
		{
			headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
		}
	);
