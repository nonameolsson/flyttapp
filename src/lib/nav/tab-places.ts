import type { Opener } from './opened-from.ts';

/**
 * Where the member was in each of the phone's tabs, so that a tab opens there
 * again: the page, how far down, and where its arrow leads. In this browser
 * tab only, and cleared at sign-out.
 */

const KEY = 'flyttapp:tab-places';

export type TabPlace = {
	/** Path and query. */
	path: string;
	y: number;
	opener: Opener | null;
};

/** Per tab, by the tab's own path ("/search"). */
export type TabPlaces = Record<string, TabPlace>;

export function readTabPlaces(): TabPlaces {
	try {
		const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
		return kept && typeof kept === 'object' ? (kept as TabPlaces) : {};
	} catch {
		return {};
	}
}

/** The places with one tab's changed; also stored, when the browser lets us. */
export function rememberTabPlace(places: TabPlaces, tab: string, place: TabPlace): TabPlaces {
	// The page its arrow leads to is no longer behind it in the history.
	const opener = place.opener && { ...place.opener, steps: 0 };
	return keepTabPlaces({ ...places, [tab]: { ...place, opener } });
}

export function keepTabPlaces(places: TabPlaces): TabPlaces {
	try {
		sessionStorage.setItem(KEY, JSON.stringify(places));
	} catch {
		// Storage is off or full: kept until the next reload.
	}
	return places;
}

export function forgetTabPlaces() {
	try {
		sessionStorage.removeItem(KEY);
	} catch {
		// Storage is off: nothing was kept.
	}
}
