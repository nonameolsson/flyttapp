/**
 * The household pages were regrouped by task: search areas and landlords went
 * to Sökning, costs and message templates to Ekonomi, and the members to
 * Settings. This maps an old address to its new one, so saved links and
 * bookmarks keep working. Returns null for an address that never existed.
 */
const MOVED: Record<string, string> = {
	'': '/settings/household',
	areas: '/search/areas',
	landlords: '/search/landlords',
	costs: '/finances',
	messages: '/finances/summary#templates',
	towns: '/search/towns'
};

/** The new address for a path under `/household`, e.g. `areas/abc` for `/household/areas/abc`. */
export function movedHouseholdPath(rest: string): string | null {
	const parts = rest.split('/').filter(Boolean);
	const [first = '', ...more] = parts;
	const target = MOVED[first];
	if (target === undefined) return null;
	// Only an area has a page under it (areas/<id>).
	if (more.length === 0) return target;
	return first === 'areas' && more.length === 1 ? `${target}/${more[0]}` : null;
}
