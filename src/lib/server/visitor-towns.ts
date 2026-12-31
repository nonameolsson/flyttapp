import { isFetched, type Landlord } from '#lib/landlords.ts';
import { localLandlords } from '#lib/onboarding.ts';
import type { TownRow } from '#lib/supabase/database.types.ts';
import { foldTown, townFromRow, townNamed, townQuery, type Town } from '#lib/towns.ts';
import { loadLandlords } from './landlords.ts';
import { createAdminClient } from './supabase.ts';

/** A town and the landlords there whose own sites the app reads. */
export type VisitorTown = Town & { landlords: Pick<Landlord, 'id' | 'name'>[] };

const withLandlords = (
	row: Pick<TownRow, 'id' | 'name' | 'municipality' | 'county' | 'lat' | 'lng'>,
	catalog: Landlord[]
): VisitorTown => ({
	...townFromRow(row),
	landlords: localLandlords(catalog, row.municipality)
		.filter(isFetched)
		.map(({ id, name }) => ({ id, name }))
});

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
		.map((row) => withLandlords(row, catalog));
}

/**
 * The town a visitor means: the one they picked, else the only one with the
 * name they typed. Null when there is none, or when it cannot be looked up: the
 * visitor goes on, and chooses the town in the wizard.
 */
export async function visitorTown({
	town,
	townId
}: {
	town: string;
	townId: number | null;
}): Promise<VisitorTown | null> {
	const query = townQuery(town);
	if (query.length < 2) return null;
	try {
		if (townId === null) return townNamed(await searchTownsForVisitor(query), query);
		const admin = createAdminClient();
		const [{ data, error }, catalog] = await Promise.all([
			admin
				.from('town')
				.select('id, name, municipality, county, lat, lng')
				.eq('id', townId)
				.maybeSingle(),
			loadLandlords(admin)
		]);
		if (error) throw new Error(error.message);
		// The id is only believed with its name beside it: a visitor can send any.
		return data && data.name === town ? withLandlords(data, catalog) : null;
	} catch (error) {
		console.error("Looking up a visitor's town failed", error);
		return null;
	}
}
