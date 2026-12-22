import { m } from '#lib/paraglide/messages.js';

/** What the facts line reads of a listing. */
type Facts = {
	balcony: boolean | null;
	garden: boolean | null;
	furnished: boolean | null;
	build_year: number | null;
	renovation_year: number | null;
};

/**
 * What the listing says about the home beyond its size and rent, in one line:
 * "Balkong eller uteplats, omöblerad, byggår 1972". What it does not say, and a
 * balcony or garden it does not have, is under the fold.
 */
export function factsText(listing: Facts): string {
	const facts = [
		listing.balcony && m.listing_field_balcony(),
		listing.garden && m.listing_field_garden(),
		listing.furnished !== null && (listing.furnished ? m.facts_furnished() : m.facts_unfurnished()),
		listing.build_year && m.facts_built({ year: listing.build_year }),
		listing.renovation_year && m.facts_renovated({ year: listing.renovation_year })
	].filter((fact) => typeof fact === 'string');
	if (facts.length === 0) return m.facts_none();
	const line = facts.map((fact) => fact.toLowerCase()).join(', ');
	return line[0].toUpperCase() + line.slice(1);
}
