import type { PaperToFix } from './readiness.ts';
import { applicationItemLabel } from './summary.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';

/** Only the employment certificate is too old after a month; the others after three. */
export const isMonthOld = ({ item, state }: PaperToFix) =>
	state === 'stale' && item === 'employment_certificate';

/**
 * "anställningsintyg (Alex och Sam), boendereferens (Sam)": each paper once, with
 * whose it is. `members` is each member's name by id; a household of one is not named.
 */
export function papersText(
	papers: readonly PaperToFix[],
	members: Record<string, string>,
	locale: Language
): string {
	const list = new Intl.ListFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', { type: 'conjunction' });
	const named = Object.keys(members).length > 1;
	return [...new Set(papers.map(({ item }) => item))]
		.map((item) => {
			const label = applicationItemLabel(item, locale).toLocaleLowerCase(locale);
			if (!named) return label;
			const names = papers
				.filter((paper) => paper.item === item)
				.map(({ userId }) => members[userId] ?? m.member_unknown({}, { locale }));
			return `${label} (${list.format(names)})`;
		})
		.join(', ');
}
