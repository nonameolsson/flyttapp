import type { VisitorTown } from '#lib/server/visitor-towns.ts';
import { isUntouched, parseWishesText, wishesText, type VisitorWishes } from '#lib/visitor.ts';

/**
 * The public page's sentence and sliders (spec 7.22) as they stand, kept in sessionStorage:
 * a phone drops a page that is out of sight, and the cookie only holds what has been sent.
 */
export const SENTENCE_KEY = 'welcome:sentence';

/** Why a typed town was not picked; it is said again when the page comes back. */
const UNSURE = ['shared', 'unknown', 'failed'] as const;
export type TownUnsure = (typeof UNSURE)[number];

export type KeptSentence = {
	wishes: VisitorWishes;
	picked: VisitorTown | null;
	unsure: TownUnsure | null;
};

/** What to keep, or null when nobody has changed anything. */
export const keptSentenceText = ({ wishes, picked, unsure }: KeptSentence): string | null =>
	isUntouched(wishes) ? null : JSON.stringify({ wishes: wishesText(wishes), picked, unsure });

export function parseKeptSentence(raw: string | null): KeptSentence | null {
	if (!raw) return null;
	try {
		const kept = JSON.parse(raw) as { wishes?: unknown; picked?: unknown; unsure?: unknown };
		const wishes = typeof kept.wishes === 'string' ? parseWishesText(kept.wishes) : null;
		if (!wishes) return null;
		const picked = kept.picked as VisitorTown | null | undefined;
		const linked = picked && picked.id === wishes.townId && Array.isArray(picked.landlords);
		return {
			wishes: linked ? wishes : { ...wishes, townId: null },
			picked: linked ? picked : null,
			unsure: UNSURE.find((why) => why === kept.unsure) ?? null
		};
	} catch {
		return null;
	}
}
