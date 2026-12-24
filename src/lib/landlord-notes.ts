/**
 * What a landlord asks of its tenants, in words, from its own published policy
 * (spec 7.5). Shown on the listing page as it is; nothing is worked out from
 * it. Add a landlord, by its id in the `landlord` table, once its policy has
 * been read or it has answered. Read the policy again before changing a note,
 * and move `readAt`.
 */
import type { Locale } from '#lib/paraglide/runtime.js';

/** What a point is about; the page puts the name in front of it. */
export type LandlordTopic = 'income' | 'debts' | 'people' | 'queue' | 'other';

type Words = {
	/** The policy's name, for the link. */
	source: string;
	/** What it comes down to about income, in one line. */
	answer: string;
	/** How the landlord counts income when it differs from the figure the app shows. */
	basis?: string;
	/** One point for each topic. */
	points: { topic: LandlordTopic; text: string }[];
};

export type LandlordNote = Words & {
	url: string;
	/** The day the policy was read, YYYY-MM-DD. */
	readAt: string;
};

export const LANDLORD_NOTES: Record<
	string,
	Pick<LandlordNote, 'url' | 'readAt'> & Record<Locale, Words>
> = {
	simrishamns_bostader: {
		url: 'https://www.simrishamnsbostader.se/Content/Document/ca403834-d60c-4335-9c17-0a675f01e611',
		readAt: '2026-12-22',
		sv: {
			source: 'Simrishamns Bostäders uthyrningspolicy',
			answer: 'Regelbunden inkomst, men inget bestämt belopp.',
			points: [
				{
					topic: 'income',
					text: 'Var och en som söker ska ha regelbunden inkomst eller ha visat att den kan betala en liknande boendekostnad. Inget belopp anges.'
				},
				{
					topic: 'debts',
					text: 'Inga kvarstående skulder och inga allvarliga eller upprepade betalningsanmärkningar. Ingen hyra betald för sent de senaste 24 månaderna och inga negativa boendereferenser.'
				},
				{
					topic: 'people',
					text: 'I regel högst 2 personer i ett rum och kök, 3 i två, 4 i tre, 5 i fyra och 7 i fem.'
				},
				{ topic: 'queue', text: 'Lägenheten erbjuds i kötidsordning bland dem som har godkänts.' }
			]
		},
		en: {
			source: 'Simrishamns Bostäder’s letting policy (in Swedish)',
			answer: 'Regular income, but no set amount.',
			points: [
				{
					topic: 'income',
					text: 'Each applicant needs a regular income, or to have shown that they can pay a similar housing cost. No amount is given.'
				},
				{
					topic: 'debts',
					text: 'No remaining debts, and no serious or repeated payment remarks. No rent paid late in the last 24 months, and no negative housing references.'
				},
				{
					topic: 'people',
					text: 'As a rule at most 2 people in one room and kitchen, 3 in two, 4 in three, 5 in four and 7 in five.'
				},
				{
					topic: 'queue',
					text: 'The home is offered by time in the queue among those who are approved.'
				}
			]
		}
	},
	mkb_fastighets_ab: {
		url: 'https://mkbfastighet.se/contentassets/070dd28e20c149c7ac37a4d132a483a9/mkbs-riktlinjer-for-uthyrning-av-bostader-2025.pdf',
		readAt: '2026-12-22',
		sv: {
			source: 'MKB:s riktlinjer för uthyrning',
			answer:
				'Efter skatt: minst 1,5 gånger hyran, eller minst hela hyran per person om ni är två.',
			basis:
				'Det är era inkomster tillsammans, före skatt. MKB räknar efter skatt, och på var och en om ni är två.',
			points: [
				{
					topic: 'income',
					text: 'Söker en person ska inkomsten efter skatt vara minst 1,5 gånger månadshyran. Söker två ska var och en ha minst månadshyran efter skatt. Med ett kapital på minst tre årshyror räcker en inkomst efter skatt på halva månadshyran.'
				},
				{
					topic: 'debts',
					text: 'Högst en betalningsanmärkning de senaste 12 månaderna och högst 5\u00a0000\u00a0kr i skuld hos Kronofogden. Inga skulder till MKB eller andra fastighetsbolag, och goda boendereferenser.'
				},
				{
					topic: 'people',
					text: 'Högst 2 personer i ett rum och kök och 3 i två. I större lägenheter högst 2 per sovrum.'
				},
				{
					topic: 'other',
					text: 'MKB kan i vissa fall begära en deposition eller en borgensman. Andra krav kan gälla för student-, ungdoms- och seniorlägenheter.'
				}
			]
		},
		en: {
			source: 'MKB’s letting guidelines (in Swedish)',
			answer:
				'After tax: at least 1.5 times the rent, or at least the full rent per person if you are two.',
			basis:
				'That is your incomes together, before tax. MKB counts after tax, and each of you separately if you are two.',
			points: [
				{
					topic: 'income',
					text: 'One applicant needs an income after tax of at least 1.5 times the monthly rent. Two applicants each need at least the monthly rent after tax. With capital of at least three years’ rent, an income after tax of half the monthly rent is enough.'
				},
				{
					topic: 'debts',
					text: 'At most one payment remark in the last 12 months and at most SEK\u00a05,000 in debt at the Enforcement Authority. No debts to MKB or other landlords, and good housing references.'
				},
				{
					topic: 'people',
					text: 'At most 2 people in one room and kitchen and 3 in two. In larger homes at most 2 per bedroom.'
				},
				{
					topic: 'other',
					text: 'MKB may in some cases ask for a deposit or a guarantor. Other requirements may apply to student, youth and senior homes.'
				}
			]
		}
	},
	// Homes built with state investment aid have rules of their own, which only
	// name buildings, so the note says to check.
	balder: {
		url: 'https://www.balder.se/riktlinje-uthyrning-bostader',
		readAt: '2026-12-24',
		sv: {
			source: 'Balders riktlinje för uthyrning',
			answer: 'Före skatt: minst tre gånger hyran.',
			points: [
				{
					topic: 'income',
					text: 'Minst tre gånger hyran före skatt, eller två gånger för ålderspensionärer. Inkomsten ska vara regelbunden och kunna styrkas. Räcker en tidsbegränsad anställning eller a-kassa kortare än sex månader från tillträdet krävs en borgensman, som ska tjäna minst fyra gånger hyran före skatt.'
				},
				{
					topic: 'debts',
					text: 'Inga betalningsanmärkningar och inga förfallna, obetalda skulder. Vanliga lån som sköts är inget hinder. Balder tar kreditupplysning och kan ta boendereferenser.'
				},
				{
					topic: 'people',
					text: 'Högst 2 personer i ett rum och kök, 3 i två, 5 i tre, 6 i fyra och 8 i fem eller fler, barn inräknade.'
				},
				{
					topic: 'queue',
					text: 'Bland dem som uppfyller kraven går den som har flest ködagar hos Balder först.'
				},
				{
					topic: 'other',
					text: 'Hus byggda med statligt investeringsstöd har andra regler: där ska inkomsten före skatt räcka till hyran och minst Kronofogdens normalbelopp. Balder listar husen på sin webbplats.'
				}
			]
		},
		en: {
			source: 'Balder’s letting guidelines (in Swedish)',
			answer: 'Before tax: at least three times the rent.',
			points: [
				{
					topic: 'income',
					text: 'At least three times the rent before tax, or twice for old-age pensioners. The income must be regular and you must be able to prove it. If a temporary job or unemployment benefit lasts less than six months from the move-in date, a guarantor is needed, who must earn at least four times the rent before tax.'
				},
				{
					topic: 'debts',
					text: 'No payment remarks and no overdue, unpaid debts. Ordinary loans that are paid on time are no obstacle. Balder runs a credit check and may ask for housing references.'
				},
				{
					topic: 'people',
					text: 'At most 2 people in one room and kitchen, 3 in two, 5 in three, 6 in four and 8 in five or more, children included.'
				},
				{
					topic: 'queue',
					text: 'Among those who meet the requirements, the one with the most days in Balder’s queue comes first.'
				},
				{
					topic: 'other',
					text: 'Buildings with state investment aid have other rules: there the income before tax must cover the rent and at least the Enforcement Authority’s standard amount. Balder lists the buildings on its website.'
				}
			]
		}
	}
};

/**
 * The note for a home, by the sources it was found at: a home merged from
 * several can have its landlord through any of them. Null when unknown.
 */
export function landlordNoteFor(sources: string[], locale: Locale): LandlordNote | null {
	const id = sources.find((source) => Object.hasOwn(LANDLORD_NOTES, source));
	if (!id) return null;
	const { url, readAt, [locale]: words } = LANDLORD_NOTES[id];
	return { url, readAt, ...words };
}

/** A line of a landlord's rules about an offer, with where it can be read. */
export type OfferRule = { text: string; source: string; url: string; readAt: string };

export type OfferRules = {
	/** What saying no, or not answering, can cost. Null when not read. */
	refusal: OfferRule | null;
	/** What a signed contract does to the household's place in the queue. */
	signing: OfferRule | null;
};

type OfferRuleNote = { url: string; readAt: string } & Record<
	Locale,
	{ source: string; text: string }
>;

/**
 * What landlords' own rules say about an offer (spec 7.3), shown beside it as
 * information, never a stop. Read the rules again before changing a line, and
 * move `readAt`. MKB lets through Boplats Syd, whose queue rules apply.
 */
export const OFFER_RULES: Record<string, { refusal?: OfferRuleNote; signing?: OfferRuleNote }> = {
	simrishamns_bostader: {
		// The policy says a block of 3 months and the website 4: both are said.
		refusal: {
			url: 'https://www.simrishamnsbostader.se/Content/Document/ca403834-d60c-4335-9c17-0a675f01e611',
			readAt: '2026-12-23',
			sv: {
				source: 'Simrishamns Bostäders uthyrningspolicy',
				text: 'Efter tre nej eller uteblivna svar kan ni inte söka nya lägenheter i tre till fyra månader.'
			},
			en: {
				source: 'Simrishamns Bostäder’s letting policy (in Swedish)',
				text: 'After three refusals or missed answers you cannot apply for new homes for three to four months.'
			}
		},
		signing: {
			url: 'https://www.simrishamnsbostader.se/Content/Document/ca403834-d60c-4335-9c17-0a675f01e611',
			readAt: '2026-12-23',
			sv: {
				source: 'Simrishamns Bostäders uthyrningspolicy',
				text: 'När ni skriver kontrakt avaktiveras ni automatiskt som sökande.'
			},
			en: {
				source: 'Simrishamns Bostäder’s letting policy (in Swedish)',
				text: 'When you sign a contract you are automatically removed as applicants.'
			}
		}
	},
	mkb_fastighets_ab: {
		signing: {
			url: 'https://www.boplatssyd.se/kundtjanst/fullstandiga-koregler',
			readAt: '2026-12-23',
			sv: {
				source: 'Boplats Syds köregler',
				text: 'När ni skriver ett kontrakt med besittningsskydd nollställs er kötid hos Boplats Syd.'
			},
			en: {
				source: 'Boplats Syd’s queue rules (in Swedish)',
				text: 'When you sign a contract with security of tenure, your queue time at Boplats Syd is reset to zero.'
			}
		}
	}
};

/** The rules for a home, by the sources it was found at, as `landlordNoteFor()`. */
export function offerRulesFor(sources: string[], locale: Locale): OfferRules {
	const rule = (kind: 'refusal' | 'signing'): OfferRule | null => {
		const id = sources.find(
			(source) => Object.hasOwn(OFFER_RULES, source) && OFFER_RULES[source][kind]
		);
		if (!id) return null;
		const { url, readAt, [locale]: words } = OFFER_RULES[id][kind]!;
		return { url, readAt, ...words };
	};
	return { refusal: rule('refusal'), signing: rule('signing') };
}
