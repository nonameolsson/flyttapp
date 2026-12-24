// What a warning sign is called (spec 7.9), on the listing page and in alerts.
import type { AiSign } from '#lib/listings/ai-signs.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language } from '#lib/supabase/database.types.ts';
import { isWarned, listingSigns, openSigns, type ScamRow, type SignKind } from './warning-signs.ts';

export const signLabel: Record<SignKind, (locale?: Language) => string> = {
	pay_before_viewing: (locale) => m.warning_pay_before_viewing({}, { locale }),
	landlord_abroad: (locale) => m.warning_landlord_abroad({}, { locale }),
	keys_by_post: (locale) => m.warning_keys_by_post({}, { locale }),
	unsafe_payment: (locale) => m.warning_unsafe_payment({}, { locale }),
	no_viewing: (locale) => m.warning_no_viewing({}, { locale }),
	contact_only: (locale) => m.warning_contact_only({}, { locale }),
	low_rent: (locale) => m.warning_low_rent({}, { locale })
};

/** Why a sign matters, in a line: a sign with no reason is only a claim. */
export const signWhy: Record<SignKind, () => string> = {
	pay_before_viewing: () => m.warning_why_pay_before_viewing(),
	landlord_abroad: () => m.warning_why_landlord_abroad(),
	keys_by_post: () => m.warning_why_keys_by_post(),
	unsafe_payment: () => m.warning_why_unsafe_payment(),
	no_viewing: () => m.warning_why_no_viewing(),
	contact_only: () => m.warning_why_contact_only(),
	low_rent: () => m.warning_why_low_rent()
};

/** A home as pending_alerts() gives it: its text, sources and scam_flag rows. */
export type AlertedHome = {
	title: string | null;
	description: string | null;
	sources: { source: string }[];
	scam_flags?: ScamRow[];
	/** What the AI found in this text (`withWarningSigns()`). */
	ai_signs?: AiSign[] | null;
};

/**
 * What a push says about a home with a label on it, such as "Varningstecken:
 * betalning före visning"; null without one. The rent is not compared here, as
 * on the feed.
 */
export function warningNote(home: AlertedHome, language: Language): string | null {
	const signs = listingSigns({
		title: home.title,
		description: home.description,
		sources: home.sources.map((source) => source.source),
		ai: home.ai_signs
	});
	const rows = home.scam_flags ?? [];
	if (!isWarned(signs, rows)) return null;
	const named = [...new Set(openSigns(signs, rows).map((sign) => sign.kind))].map((kind) =>
		signLabel[kind](language)
	);
	if (rows.some((row) => row.sign === null))
		named.push(m.warning_flagged({}, { locale: language }));
	return m.warning_note(
		{ signs: named.join(', ').toLocaleLowerCase(language) },
		{ locale: language }
	);
}
