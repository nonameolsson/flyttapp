import { resolve } from '$app/paths';
import { currentStatus } from '#lib/listings/status.ts';
import { isFounder, startPage, type Place, type WizardState } from '#lib/onboarding.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';

/** A home with one of these is not under way: nothing was done, or it came to nothing. */
const NOT_UNDER_WAY: ReadonlySet<string> = new Set(['new', 'rejected', 'declined', 'signed']);

/** What the setup wizard knows about the member and their household (spec 7.1). */
export async function loadWizardState(
	locals: App.Locals,
	profile: { household_id: string | null; display_name: string | null },
	place: Place | null = null
): Promise<WizardState> {
	const displayName = profile.display_name;
	if (!profile.household_id) {
		return {
			hasHousehold: false,
			founder: true,
			areas: 0,
			displayName,
			signed: false,
			underWay: 0,
			place
		};
	}
	const { supabase } = locals;
	const [household, areas, members, move, statuses, hidden] = await Promise.all([
		supabase.from('household').select('created_by').eq('id', profile.household_id).single(),
		supabase.from('search_area').select('id', { count: 'exact', head: true }),
		supabase.from('profile').select('id'),
		loadCurrentMove(supabase, locals.user!.id),
		supabase.from('listing_status').select('listing_id, status, changed_at'),
		supabase.from('listing_hidden').select('listing_id')
	]);
	const notWanted = new Set(hidden.data?.map((row) => row.listing_id));
	const histories = Map.groupBy(statuses.data ?? [], (row) => row.listing_id);
	return {
		hasHousehold: true,
		founder: isFounder(
			household.data?.created_by ?? null,
			locals.user!.id,
			(members.data ?? []).map((p) => p.id)
		),
		areas: areas.count ?? 0,
		displayName,
		signed: Boolean(move?.move),
		underWay: [...histories].filter(
			([id, history]) =>
				!notWanted.has(id) && !NOT_UNDER_WAY.has(currentStatus(history)?.status ?? 'new')
		).length,
		place
	};
}

/** The address the finished wizard opens: Flytten asks for the plan at once when there is none. */
export async function startAddress(locals: App.Locals, state: WizardState): Promise<string> {
	switch (startPage(state)) {
		case 'move': {
			const loaded = await loadCurrentMove(locals.supabase, locals.user!.id);
			return `${resolve('/(app)/move')}${loaded?.move?.plan ? '' : '?new'}`;
		}
		case 'ongoing':
			return resolve('/(app)/ongoing');
		case 'feed':
			return resolve('/(app)');
	}
}
