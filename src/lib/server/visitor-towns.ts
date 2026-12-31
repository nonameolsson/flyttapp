import { isFetched } from '#lib/landlords.ts';
import { localLandlords } from '#lib/onboarding.ts';
import { townFromRow, type Town } from '#lib/towns.ts';
import { loadLandlords } from './landlords.ts';
import { createAdminClient } from './supabase.ts';

/** A town and the landlords there whose own sites the app reads. */
export type VisitorTown = Town & { landlords: string[] };

/** Letters without their marks, as `private.fold_town_name()` does: "Malmo" finds Malmö. */
const FOLDED: Record<string, string> = {
	å: 'a',
	ä: 'a',
	ö: 'o',
	é: 'e',
	è: 'e',
	ü: 'u',
	æ: 'a',
	ø: 'o'
};
export const foldTown = (text: string) =>
	text.toLowerCase().replace(/[åäöéèüæø]/g, (letter) => FOLDED[letter]);

/** The query as a pattern that finds a letter with or without its marks; LIKE's own signs are dropped. */
export const townPattern = (query: string) =>
	`${foldTown(query)
		.replace(/[%_\\*]/g, '')
		.replace(/[aoeu]/g, '_')}%`;

/**
 * The town search for people who are not signed in (spec 7.22). Towns and the
 * landlord catalog are for members (`search_towns()`), so the secret key reads
 * them, and only what the public page shows leaves here.
 */
export async function searchTownsForVisitor(query: string): Promise<VisitorTown[]> {
	const folded = foldTown(query);
	const admin = createAdminClient();
	const [{ data, error }, catalog] = await Promise.all([
		admin
			.from('town')
			.select('id, name, municipality, county, lat, lng')
			.ilike('name', townPattern(query))
			.order('population', { ascending: false })
			.order('name')
			.limit(200),
		loadLandlords(admin)
	]);
	if (error) throw new Error(error.message);
	const exact = (name: string) => Number(foldTown(name) === folded);
	return data
		.filter((row) => foldTown(row.name).startsWith(folded))
		.sort((a, b) => exact(b.name) - exact(a.name))
		.slice(0, 8)
		.map((row) => ({
			...townFromRow(row),
			landlords: localLandlords(catalog, row.municipality)
				.filter(isFetched)
				.map((landlord) => landlord.name)
		}));
}
