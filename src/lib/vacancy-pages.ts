import type { Notice } from '#lib/alerts.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingVacancyPageRecipient } from '#lib/supabase/database.types.ts';

/**
 * Changes on a landlord's vacancy page that brought no new listing (issue
 * #51, spec 7.4, 7.10): the notice that tells the households following the
 * landlord to look at the page themselves.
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
	return {
		title: m.vacancy_page_notice_title({ landlord: change.landlord }, locale),
		body: m.vacancy_page_notice_body({}, locale),
		url: vacancyPagePath(change.landlord_id),
		tag: `vacancy-${change.landlord_id}`,
		kind: 'vacancy_page',
		listingId: null
	};
}
