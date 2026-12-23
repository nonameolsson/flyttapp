// The questions the app itself has for a landlord (spec 7.2): what the listing
// should say and does not. The AI summary's own questions come first, and one
// that already asks about the same thing is not asked twice.
import { m } from '#lib/paraglide/messages.js';
import type { Question } from '#lib/messages.ts';

export type OwnQuestion = { text: string; ask: Question };

type Subject = 'rent' | 'rooms' | 'size' | 'available_from' | 'deposit' | 'pets' | 'income';

const QUESTION: Record<Subject, typeof m.question_rent> = {
	rent: m.question_rent,
	rooms: m.question_rooms,
	size: m.question_size,
	available_from: m.question_available_from,
	deposit: m.question_deposit,
	pets: m.question_pets,
	income: m.landlord_income_question
};

/** How a question about the subject gives itself away, in Swedish. */
const ASKS_ABOUT: Record<Subject, RegExp> = {
	rent: /(?:vad|hur mycket|hur hög)\b.*\b(?:hyran?|månadshyran?)\b/i,
	rooms: /hur många rum|antal(?:et)? rum/i,
	size: /hur stor (?:är )?(?:bostaden|lägenheten|den)\b|kvadrat|kvm|boyta/i,
	available_from: /inflytt|tillträde|flytta in|ledig från|när (?:är|blir) .*ledig/i,
	deposit: /deposition/i,
	pets: /djur|\bkatt|\bhund/i,
	income: /inkomst/i
};

export type Unsaid = {
	rent_sek: number | null;
	rooms: number | null;
	size_m2: number | null;
	available_from: string | null;
	/** What the text says about a deposit; null when it says nothing. */
	deposit: unknown;
	/** Whether pets are allowed, as `rulesInText()` reads it. */
	pets: boolean | 'agreed' | null;
};

/** What to ask about, in the order it decides. */
export function ownQuestions(
	listing: Unsaid,
	{ hasPets, askIncome }: { hasPets: boolean; askIncome: boolean },
	asked: readonly Question[] = []
): OwnQuestion[] {
	const unsaid: [Subject, boolean][] = [
		['rent', listing.rent_sek === null],
		['rooms', listing.rooms === null],
		['size', listing.size_m2 === null],
		['available_from', listing.available_from === null],
		['deposit', listing.deposit === null],
		['pets', hasPets && (listing.pets === null || listing.pets === 'agreed')],
		['income', askIncome]
	];
	return unsaid
		.filter(([subject, ask]) => ask && !asked.some(({ sv }) => ASKS_ABOUT[subject].test(sv)))
		.map(([subject]) => ({
			text: QUESTION[subject](),
			ask: {
				sv: QUESTION[subject]({}, { locale: 'sv' }),
				en: QUESTION[subject]({}, { locale: 'en' })
			}
		}));
}

/** Whether a member's own words about pets say that there are any. */
export function mentionsPets(text: string | null | undefined): boolean {
	const said = (text ?? '').trim();
	return said !== '' && !/^(?:nej|ing(?:a|en|et)|no(?:ne)?|-+|–)(?!\p{L})/iu.test(said);
}
