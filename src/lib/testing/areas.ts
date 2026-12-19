import type { SearchArea } from '#lib/area.ts';

/** A sample search area for tests: Simrishamn, the first town (spec 4). */
export const SIMRISHAMN: SearchArea = {
	id: '00000000-0000-0000-0000-0000000000a1',
	name: 'Simrishamn',
	// Stortorget, Simrishamn.
	center: { lat: 55.5565, lng: 14.3532 },
	qasaArea: 'se/simrishamn',
	landlords: ['simrishamns_bostader']
};
