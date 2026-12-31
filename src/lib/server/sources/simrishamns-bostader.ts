import {
	mapRentalObject,
	rentalObjectSource,
	type RentalObject,
	type RentalObjectSite
} from './rental-object-list.ts';
import type { NormalizedListing } from './types.ts';

/**
 * Simrishamns Bostäder (spec 5), the municipal housing company: first-hand
 * rentals. Its own site lists vacancies (it does not use Boio, which has no
 * Simrishamn listings), in the JSON list `rental-object-list.ts` reads. The
 * site has no robots.txt.
 *
 * Runs for areas that turned it on. The company covers Simrishamn
 * municipality only; the radius filter in scoring decides what is shown.
 *
 * The balcony and garden are left unknown: the area texts sometimes say
 * "uteplats eller balkong", which is not per flat. The floor plan comes from
 * each home's own page (checked 2026-12-29: 7 of 15 had one as a picture), and so
 * does the main photo. The other photos load from an interface that asks for a
 * key, so they are left.
 */
const SITE: RentalObjectSite = {
	name: 'simrishamns_bostader',
	label: 'Simrishamns Bostäder',
	baseUrl: 'https://www.simrishamnsbostader.se',
	floorPlans: true
};

export type SimrishamnsBostaderObject = RentalObject;

/** Maps one vacancy into the common listing model. */
export function mapSimrishamnsBostaderObject(item: SimrishamnsBostaderObject): NormalizedListing {
	return mapRentalObject(SITE, item);
}

export const simrishamnsBostader = rentalObjectSource(SITE);
