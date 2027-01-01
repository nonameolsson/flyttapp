import { error } from '@sveltejs/kit';
import { loadOngoing, scoreSaved } from '#lib/server/ongoing.ts';
import { statusActions } from '#lib/server/status-actions.ts';
import { upcomingViewings } from '#lib/server/viewing.ts';
import type { Actions, PageServerLoad } from './$types';

/** På gång (spec 7.3): the homes the household has acted on, and what each asks for. */
export const load: PageServerLoad = async ({ locals, parent }) => {
	const me = locals.user!.id;
	const [homes, preferences, viewings, members, { areas }] = await Promise.all([
		loadOngoing(locals.supabase, me),
		locals.supabase.from('user_preferences').select('*').eq('user_id', me).single(),
		// "Time for the viewing" (spec 7.15).
		upcomingViewings(locals.supabase),
		// Who did what is said by name (spec 7.3).
		locals.supabase.from('profile').select('id, display_name'),
		parent()
	]);
	if (!homes) error(500, 'Listings could not be loaded');
	if (!preferences.data) error(500, 'Preferences missing');
	// Without the names the page only leaves them out.
	if (members.error) console.error('Loading the members failed', members.error.message);
	const other = members.data?.find(({ id }) => id !== me);

	const now = new Date();
	const scores = await scoreSaved(locals.supabase, homes, preferences.data, areas, now);
	return {
		homes: homes.map((home) => ({ ...home, score: scores[home.id] ?? null })),
		/** The other member, once they have written their name. */
		other: other?.display_name ? { id: other.id, name: other.display_name } : null,
		viewings,
		userId: me,
		timeZone: preferences.data.time_zone,
		/** After how many days the page asks about an application (spec 7.7). */
		followUpDays: preferences.data.reminder_follow_up_days
	};
};

export const actions: Actions = statusActions;
