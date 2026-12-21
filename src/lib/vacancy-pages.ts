import type { Notice } from '#lib/alerts.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingVacancyPageRecipient } from '#lib/supabase/database.types.ts';
import { changeSentence } from '#lib/vacancy-page-change.ts';

/**
 * Changes on a landlord's vacancy page that brought no new listing (issue
 * #51, spec 7.4, 7.10): the notice that tells the households following the
 * landlord to look at the page themselves. When the AI model described the
 * change (issue #160), the notice says what changed, labelled as AI.
 */

/** The in-app address that opens a landlord's vacancy page (it redirects there). */
export function vacancyPagePath(landlordId: string): string {
	return `/landlords/${encodeURIComponent(landlordId)}/vacancies`;
}

/** The notification for one vacancy page change, in the member's language. */
export function vacancyPageNotice(
	change: PendingVacancyPageRecipient['changes'][number],
	language: Language
): Notice {
	const locale = { locale: language };
	const summary = changeSentence(change, language);
	return {
		title: m.vacancy_page_notice_title({ landlord: change.landlord }, locale),
		body: summary
			? m.vacancy_page_notice_body_ai({ summary }, locale)
			: m.vacancy_page_notice_body({}, locale),
		url: vacancyPagePath(change.landlord_id),
		tag: `vacancy-${change.landlord_id}`,
		kind: 'vacancy_page',
		listingId: null
	};
}
