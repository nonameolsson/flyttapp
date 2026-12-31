import { resolve } from '$app/paths';
import { m } from '#lib/paraglide/messages.js';
import type { Json } from '#lib/supabase/database.types.ts';

/** A home's floor plan. */
export type FloorPlan = {
	/** Its address in the ad, which its scale, rooms and furniture are saved under. */
	url: string;
	kind: 'image' | 'pdf';
	/** Where to show it from: the app makes a picture of a PDF (`src/lib/server/plan-picture.ts`). */
	picture: string;
};

/** The most shown for one home. */
const MAX_PLANS = 6;

/**
 * The floor plans of a home (spec 7.2). Each source's adapter leaves their
 * addresses in the raw record as `floorPlans`, apart from the photos, so that
 * a drawing never stands as the home's picture on the feed or is rated as a photo.
 */
export function floorPlansOf(
	listing: string,
	sources: { floor_plans: Json | null }[]
): FloorPlan[] {
	const urls = sources
		.flatMap(({ floor_plans }) => (Array.isArray(floor_plans) ? floor_plans : []))
		.filter((url): url is string => typeof url === 'string' && url.startsWith('https://'));
	return [...new Set(urls)].slice(0, MAX_PLANS).map((url) => {
		if (!/\.pdf(?:$|[?#])/i.test(url)) return { url, kind: 'image', picture: url };
		const page = resolve('/(app)/listings/[id]/plan-picture', { id: listing });
		return { url, kind: 'pdf', picture: `${page}?plan=${encodeURIComponent(url)}` };
	});
}

/**
 * What the letters on Swedish drawings usually mean. The four drawings read
 * from Simrishamns Bostäder used G, L, ST, K, F, KLK, KPR and VVB.
 */
export const PLAN_LETTERS: { letters: string; meaning: () => string }[] = [
	{ letters: 'G', meaning: m.floor_plan_letter_g },
	{ letters: 'L', meaning: m.floor_plan_letter_l },
	{ letters: 'ST', meaning: m.floor_plan_letter_st },
	{ letters: 'KLK', meaning: m.floor_plan_letter_klk },
	{ letters: 'KPR', meaning: m.floor_plan_letter_kpr },
	{ letters: 'FRD', meaning: m.floor_plan_letter_frd },
	{ letters: 'K', meaning: m.floor_plan_letter_k },
	{ letters: 'F', meaning: m.floor_plan_letter_f },
	{ letters: 'DM', meaning: m.floor_plan_letter_dm },
	{ letters: 'TM', meaning: m.floor_plan_letter_tm },
	{ letters: 'TT', meaning: m.floor_plan_letter_tt },
	{ letters: 'VVB', meaning: m.floor_plan_letter_vvb }
];
