import { m } from '#lib/paraglide/messages.js';
import type { MonthlyCost } from '#lib/costs.ts';
import { formatNumber } from './labels.ts';

/** Whether pets are allowed; `agreed` when the landlord wants to be asked. */
export type Pets = boolean | 'agreed' | null;

/** What the facts line reads of a listing. */
type Facts = {
	balcony: boolean | null;
	garden: boolean | null;
	furnished: boolean | null;
	build_year: number | null;
	renovation_year: number | null;
	/** Whether pets and smoking are allowed, where the text says so (`rulesInText()`). */
	pets?: Pets;
	smoking?: boolean | null;
};

/**
 * What the listing says about the home beyond its size and rent, in one line:
 * "Balkong eller uteplats, omöblerad, byggår 1972". A balcony it says is not
 * there is named too; what it does not say is under the fold.
 */
export function factsText(listing: Facts): string {
	return inALine(factsOf(listing)) ?? m.facts_none();
}

function inALine(facts: string[]): string | null {
	if (facts.length === 0) return null;
	const line = facts.map((fact) => fact.toLowerCase()).join(', ');
	return line[0].toUpperCase() + line.slice(1);
}

function factsOf(listing: Facts): string[] {
	const has = (value: boolean | null | undefined, yes: () => string, no: () => string) =>
		value === null || value === undefined ? null : value ? yes() : no();
	return [
		has(listing.balcony, m.listing_field_balcony, m.facts_no_balcony),
		has(listing.garden, m.listing_field_garden, m.facts_no_garden),
		has(listing.furnished, m.facts_furnished, m.facts_unfurnished),
		listing.pets === 'agreed'
			? m.facts_pets_agreed()
			: has(listing.pets, m.facts_pets, m.facts_no_pets),
		has(listing.smoking, m.facts_smoking, m.facts_no_smoking),
		listing.build_year && m.facts_built({ year: listing.build_year }),
		listing.renovation_year && m.facts_renovated({ year: listing.renovation_year })
	].filter((fact) => typeof fact === 'string');
}

/**
 * The facts that tell homes apart, for the page's closed row, `most` of them: what
 * most homes have in common (no garden, unfurnished, no smoking) waits in the full list.
 * Null when the listing says none of them.
 */
export function tellingFacts(listing: Facts, most = 2): string | null {
	const facts = factsOf({
		...listing,
		garden: listing.garden || null,
		furnished: listing.furnished || null,
		smoking: listing.smoking || null,
		// The later of the two years says more about the home's state.
		build_year: listing.renovation_year ? null : listing.build_year
	});
	return inALine(facts.slice(0, most));
}

/** "Husdjur efter överenskommelse", "pets on request": neither a yes nor a no. */
const PETS_AGREED =
	/(?:djur|pets)\s+(?:är\s+|are\s+)?(?:\p{L}+\s+){0,3}?(?:(?:efter|enligt|i|vid)\s+(?:\p{L}+\s+)?(?:överens|samråd|förfrågan|godkännande)|(?:by|on|upon|with|subject to)\s+(?:\p{L}+\s+)?(?:agreement|request|approval|arrangement))/iu;
const PETS_NO =
	/(?:inga|ej|inte|utan|no)\s+(?:hus|päls)?(?:djur|pets)|djurs?fri|(?:djur|pets)\s+(?:är\s+|are\s+)?(?:\p{L}+\s+)?(?:ej|inte|not)(?!\p{L})/iu;
const PETS_YES =
	/(?:djur|pets)\s+(?:är\s+|are\s+)?(?:tillåt|välkom|accepteras|går bra|ok(?:ej)?(?!\p{L})|allowed|welcome)/iu;
const SMOKING_NO =
	/rökfri|(?:ej|inga|icke|inte|no|non)[\s-]*(?:rök|smok)|smoke-?free|rökning\s+(?:är\s+)?(?:\p{L}+\s+)?(?:ej|inte|förbjud)/iu;

/** Pets and smoking, only where the listing's own words settle it; null when they do not. */
export function rulesInText(text: string | null): { pets: Pets; smoking: false | null } {
	const said = text ?? '';
	const pets = PETS_AGREED.test(said)
		? 'agreed'
		: PETS_NO.test(said)
			? false
			: PETS_YES.test(said)
				? true
				: null;
	return { pets, smoking: SMOKING_NO.test(text ?? '') ? false : null };
}

/** What a listing's text may tell about, in the order worth naming. */
const TOPICS: [RegExp, () => string][] = [
	[/kök|kitchen/i, () => m.topic_kitchen()],
	[/badrum|dusch|bathroom|shower/i, () => m.topic_bathroom()],
	[/tvättstuga|tvättmaskin|laundry|washing machine/i, () => m.topic_laundry()],
	[/förråd|källare|vind|storage|basement/i, () => m.topic_storage()],
	[/parkering|garage|p-plats|parking/i, () => m.topic_parking()],
	[/hiss(?!\p{L})|\belevator|\blift\b/iu, () => m.topic_lift()],
	[/djur|\bpets?\b/i, () => m.topic_pets()],
	[/buss|tåg|station|\bbus\b|train/i, () => m.topic_transport()]
];

/** "Om kök, badrum och tvättstuga": what a long text covers; its opening when that is unclear. */
export function descriptionAnswer(text: string, locale: string): string {
	const topics = TOPICS.filter(([words]) => words.test(text)).map(([, name]) => name());
	if (topics.length < 2) return openingText(text);
	const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(topics.slice(0, 4));
	return topics.length > 4
		? m.description_about_more({ topics: list })
		: m.description_about({ topics: list });
}

/** The start of a text, cut between words, for a line that shows what it is about. */
export function openingText(text: string, most = 80): string {
	const line = text.replace(/\s+/g, ' ').trim();
	if (line.length <= most) return line;
	const cut = line.slice(0, most + 1);
	const space = cut.lastIndexOf(' ');
	return cut.slice(0, space > 0 ? space : most).replace(/[\s.,;:!?–-]+$/, '') + '…';
}

/** What the monthly cost is made of: "Hyra 8 900 + 1 018 kr el, internet och övrigt". */
export function costAnswer(
	cost: Pick<MonthlyCost, 'rent' | 'total' | 'lines'>,
	label: (item: MonthlyCost['lines'][number]['item']) => string,
	locale: string
): string {
	const list = (lines: MonthlyCost['lines']) =>
		new Intl.ListFormat(locale, { type: 'conjunction' }).format(
			lines.map((line) => label(line.item).toLowerCase())
		);
	const rent = formatNumber(cost.rent);
	const extra = cost.lines.filter((line) => (line.amount ?? 0) > 0);
	const unknown = cost.lines.filter((line) => line.amount === null);
	const answer =
		extra.length > 0
			? m.cost_answer({ rent, extra: formatNumber(cost.total - cost.rent), items: list(extra) })
			: m.cost_answer_rent({ rent });
	return unknown.length > 0 ? m.cost_answer_unknown({ answer, items: list(unknown) }) : answer;
}
