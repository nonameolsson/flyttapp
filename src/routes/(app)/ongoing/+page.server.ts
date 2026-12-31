import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import { loadFeedPlans, moveSlip } from '#lib/server/move-plan.ts';
import { loadOngoing, scoreSaved } from '#lib/server/ongoing.ts';
import { statusActions } from '#lib/server/status-actions.ts';
import { upcomingViewings } from '#lib/server/viewing.ts';
import type { Actions, PageServerLoad } from './$types';

/** På gång (spec 7.3): the homes the household has acted on, and what each asks for. */
export const load: PageServerLoad = async ({ locals, parent }) => {
	const me = locals.user!.id;
	const [homes, preferences, viewings, plans, members, { areas }] = await Promise.all([
		loadOngoing(locals.supabase),
		locals.supabase.from('user_preferences').select('*').eq('user_id', me).single(),
		// "Time for the viewing" (spec 7.15).
		upcomingViewings(locals.supabase),
		// The moving plan, or the offer to make one (spec 7.19).
		loadFeedPlans(locals.supabase),
		// Who did what is said by name (spec 7.3).
		locals.supabase.from('profile').select('id, display_name'),
		parent()
	]);
	if (!homes) error(500, 'Listings could not be loaded');
	if (!preferences.data) error(500, 'Preferences missing');
	// Without the names the page only leaves them out.
	if (members.error) console.error('Loading the members failed', members.error.message);
	const other = members.data?.find(({ id }) => id !== me);

	const signed = homes
		.filter(({ status }) => status === 'signed')
		.map(({ id, title, address, type, status, changedAt }) => ({
			id,
			title,
			address,
			type,
			listing_status: [{ status, changed_at: changedAt }]
		}));
	const now = new Date();
	const scores = await scoreSaved(locals.supabase, homes, preferences.data, areas, now);
	return {
		homes: homes.map((home) => ({ ...home, score: scores[home.id] ?? null })),
		/** The other member, once they have written their name. */
		other: other?.display_name ? { id: other.id, name: other.display_name } : null,
		viewings,
		userId: me,
		timeZone: preferences.data.time_zone,
		moving: moveSlip(plans, signed, {
			today: todayIn(preferences.data.time_zone, now),
			now,
			askedPlanId: preferences.data.search_asked_plan_id,
			language: getLocale(),
			me
		})
	};
};

export const actions: Actions = statusActions;
