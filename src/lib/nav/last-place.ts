import type { Opener } from './opened-from.ts';
import type { TabPlaces } from './tab-places.ts';

/**
 * Where the member was when the app went into the background (spec 9, Phone
 * layout). An iPhone closes an app on the home screen after a while, and then
 * starts it on its first page: this is what takes the member back. The page's
 * address is also kept in a cache, since the service worker, which answers the
 * first request, cannot read localStorage. Cleared at sign-out.
 */

const KEY = 'flyttapp:last-place';
/** Emptied by nobody but this file: the worker drops only its own caches. */
const CACHE = 'app-window';
const PLACE = '/last-place';

/** Away for longer, the member starts over. */
export const LAST_PLACE_MS = 3 * 60 * 60_000;

export type LastPlace = {
	at: number;
	/** Path and query. */
	path: string;
	y: number;
	/** The pages behind it. */
	opener: Opener | null;
	tabs: TabPlaces;
};

/** Recent enough, and of today: the day's first start opens what is due (spec 7.3). */
export function isRecent(at: unknown, now = Date.now()): boolean {
	if (typeof at !== 'number' || at > now || now - at > LAST_PLACE_MS) return false;
	return new Date(at).toDateString() === new Date(now).toDateString();
}

/** An app on an iPhone's or iPad's home screen, the only one that is started over like this. */
const onHomeScreen = () => (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Call when the app goes out of sight. */
export async function rememberLastPlace(place: Omit<LastPlace, 'at'>): Promise<void> {
	if (!onHomeScreen()) return;
	const at = Date.now();
	try {
		localStorage.setItem(KEY, JSON.stringify({ ...place, at }));
		const cache = await caches.open(CACHE);
		await cache.put(PLACE, new Response(JSON.stringify({ at, path: place.path })));
	} catch {
		// Storage full or off: the app starts on its first page.
	}
}

/** When the app has just started, with nothing in sessionStorage: where the member was, if this is that page. */
export function lastPlaceAt(path: string): LastPlace | null {
	if (!onHomeScreen()) return null;
	try {
		const place = JSON.parse(localStorage.getItem(KEY) ?? 'null') as LastPlace | null;
		return place && place.path === path && isRecent(place.at) ? place : null;
	} catch {
		return null;
	}
}

/** In the service worker: the address to start on in place of the first page. */
export async function lastPath(): Promise<string | null> {
	try {
		const kept = await caches.match(PLACE, { cacheName: CACHE });
		const { at, path } = ((await kept?.json()) ?? {}) as Partial<LastPlace>;
		// Only paths inside the app; the first page needs no detour.
		return isRecent(at) && typeof path === 'string' && /^\/[^/\\]/.test(path) ? path : null;
	} catch {
		return null;
	}
}

export function forgetLastPlace() {
	try {
		localStorage.removeItem(KEY);
		void caches
			.open(CACHE)
			.then((cache) => cache.delete(PLACE))
			.catch(() => {});
	} catch {
		// Storage is off: nothing was kept.
	}
}
