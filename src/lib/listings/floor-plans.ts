import type { Json } from '#lib/supabase/database.types.ts';

/** A home's floor plan as the ad has it: a picture to show, or a PDF to open. */
export type FloorPlan = { url: string; kind: 'image' | 'pdf' };

/** The most shown for one home. */
const MAX_PLANS = 6;

/**
 * The floor plans of a home (spec 7.2). Each source's adapter leaves their
 * addresses in the raw record as `floorPlans`, apart from the photos, so that
 * a drawing never stands as the home's picture on the feed or is rated as a photo.
 */
export function floorPlansOf(sources: { floor_plans: Json | null }[]): FloorPlan[] {
	const urls = sources
		.flatMap(({ floor_plans }) => (Array.isArray(floor_plans) ? floor_plans : []))
		.filter((url): url is string => typeof url === 'string' && url.startsWith('https://'));
	return [...new Set(urls)].slice(0, MAX_PLANS).map((url) => ({
		url,
		kind: /\.pdf(?:$|[?#])/i.test(url) ? 'pdf' : 'image'
	}));
}
