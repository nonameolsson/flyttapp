import type { FetchedSourceName } from '#lib/supabase/database.types.ts';

/**
 * Local landlords that have an adapter (spec 5, 7.10). A household turns them
 * on per search area. Each one covers one municipality; when a town is set
 * up, check which landlords there publish listings and add an adapter in
 * `src/lib/server/sources/` for each one worth covering.
 */
export type Landlord = {
	name: FetchedSourceName;
	/** The municipality (kommun) whose homes the landlord lets. */
	municipality: string;
};

export const LANDLORDS: Landlord[] = [{ name: 'simrishamns_bostader', municipality: 'Simrishamn' }];
