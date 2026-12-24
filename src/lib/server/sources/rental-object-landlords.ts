import { rentalObjectSource } from './rental-object-list.ts';

/**
 * Landlords in Stockholm county (spec 5) whose vacancies come in the list that
 * `rental-object-list.ts` reads: one request each a run, no login.
 *
 * Checked 2026-12-24: none of the three hosts has a robots.txt (404), and none
 * of the landlords' sites publishes terms for using it (Telge's "Om
 * webbplatsen" and the others' pages on cookies and personal data say nothing
 * about automated reading).
 */

/** Telge Bostäder, Södertälje's municipal housing company: by queue points, a few by lot. */
export const telgeBostader = rentalObjectSource({
	name: 'telge_bostader',
	label: 'Telge Bostäder',
	baseUrl: 'https://kundportal.telge.se',
	outdoorFromProperties: true,
	onlyForEveryone: true,
	lotteryNote: 'BoLotto: lägenheten lottas ut bland dem som anmält sig, köpoängen räknas inte.'
});

/** Sollentunahem, Sollentuna's municipal housing company: by queue time only. */
export const sollentunahem = rentalObjectSource({
	name: 'sollentunahem',
	label: 'Sollentunahem',
	baseUrl: 'https://minasidor.sollentunahem.se',
	outdoorFromProperties: true,
	onlyForEveryone: true
});

/**
 * Sveafastigheter, a private landlord in about 50 municipalities. Its homes are
 * read from its own site, but people apply for them through HomeQ, which the
 * app does not read. Most ads give no last day to apply.
 */
export const sveafastigheter = rentalObjectSource({
	name: 'sveafastigheter',
	label: 'Sveafastigheter',
	baseUrl: 'https://minasidor.sveafastigheter.se',
	outdoorFromProperties: true,
	onlyForEveryone: true,
	byMunicipality: true,
	note: 'Intresseanmälan görs via HomeQ.'
});
