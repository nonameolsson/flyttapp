import type { Json } from '#lib/supabase/database.types.ts';
import { USER_AGENT } from './types.ts';

/**
 * What a home's own page adds to the list its landlord publishes: the floor
 * plan, and more photos (spec 5). Kept in the listing's raw record as `page`,
 * so a page is read once.
 */
export type HomePage = {
	/** When it was read, as an ISO time. */
	readAt: string;
	images: string[];
	floorPlans: string[];
	/** Which reading of the page this is; missing means the first. */
	version?: number;
};

/** Pages read per run, so that a landlord with many homes gets a few requests an hour. */
const MAX_PER_RUN = 5;
/** A page without a floor plan is read again after this long: the plan may be added later. */
const AGAIN_MS = 24 * 60 * 60_000;

/** The page an earlier run read, from the listing's raw record. */
export function savedHomePage(raw: Json | undefined): HomePage | null {
	const page = (raw as { page?: Partial<HomePage> | null } | null | undefined)?.page;
	return page &&
		typeof page.readAt === 'string' &&
		Array.isArray(page.images) &&
		Array.isArray(page.floorPlans)
		? (page as HomePage)
		: null;
}

type Options = {
	homes: { id: string; url: string }[];
	saved?: ReadonlyMap<string, Json>;
	fetcher: typeof fetch;
	/** Reads the photos and the floor plans out of a page. */
	parse: (html: string) => Pick<HomePage, 'images' | 'floorPlans'>;
	/** Raise it when `parse` finds more than before: saved pages are then read once more. */
	version?: number;
	pauseMs?: number;
	now?: () => number;
};

/**
 * The page of every home, by its id: as saved, or read now for homes that lack
 * one. The list is what matters, so a page that cannot be read never fails the
 * run: it is tried again next hour, or the day after when the site has none.
 */
export async function readHomePages({
	homes,
	saved,
	fetcher,
	parse,
	version = 1,
	pauseMs = 1000,
	now = Date.now
}: Options): Promise<Map<string, HomePage>> {
	const pages = new Map<string, HomePage>();
	const unread: typeof homes = [];
	const old: typeof homes = [];
	for (const home of homes) {
		const page = savedHomePage(saved?.get(home.id));
		if (page) pages.set(home.id, page);
		if (!page || (page.version ?? 1) < version) unread.push(home);
		else {
			if (page.floorPlans.length === 0 && now() - Date.parse(page.readAt) > AGAIN_MS)
				old.push(home);
		}
	}

	for (const [i, { id, url }] of [...unread, ...old].slice(0, MAX_PER_RUN).entries()) {
		if (i > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
		try {
			const response = await fetcher(url, {
				headers: { accept: 'text/html', 'user-agent': USER_AGENT }
			});
			if (!response.ok) {
				console.warn(`Reading ${url} failed: HTTP ${response.status}`);
				if (response.status === 429) break;
				// One broken page waits a day, so it never keeps the others from being read.
				const { images, floorPlans } = pages.get(id) ?? { images: [], floorPlans: [] };
				pages.set(id, { readAt: new Date(now()).toISOString(), images, floorPlans, version });
				continue;
			}
			const found = parse(await response.text());
			pages.set(id, { readAt: new Date(now()).toISOString(), ...found, version });
		} catch (err) {
			console.warn(`Reading ${url} failed`, err);
			break;
		}
	}
	return pages;
}
