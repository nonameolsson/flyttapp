import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { todayIn } from '#lib/queues.ts';
import { loadFeedPlans, moveSlip } from '#lib/server/move-plan.ts';
import { loadOngoing } from '#lib/server/ongoing.ts';
import { upcomingViewings } from '#lib/server/viewing.ts';
import type { PageServerLoad } from './$types';

/** På gång (spec 7.3): the homes the household has acted on, and what each asks for. */
export const load: PageServerLoad = async ({ locals }) => {
	const me = locals.user!.id;
	const [homes, preferences, viewings, plans, signed] = await Promise.all([
		loadOngoing(locals.supabase),
		locals.supabase
			.from('user_preferences')
			.select('time_zone, search_asked_plan_id')
			.eq('user_id', me)
			.single(),
		// "Time for the viewing" (spec 7.15).
		upcomingViewings(locals.supabase),
		// The moving plan, or the offer to make one (spec 7.19).
		loadFeedPlans(locals.supabase),
		locals.supabase
			.from('listing')
			.select('id, title, address, type, listing_status!inner (status, changed_at)')
			.is('removed_by_admin_at', null)
			.order('first_seen_at', { ascending: false })
	]);
	if (!homes) error(500, 'Listings could not be loaded');
	if (!preferences.data) error(500, 'Preferences missing');
	// Without them only the offer of a moving plan is missing.
	if (signed.error) console.error('Loading signed homes failed', signed.error.message);

	const now = new Date();
	return {
		homes,
		viewings,
		userId: me,
		timeZone: preferences.data.time_zone,
		moving: moveSlip(plans, signed.data ?? [], {
			today: todayIn(preferences.data.time_zone, now),
			now,
			askedPlanId: preferences.data.search_asked_plan_id,
			language: getLocale(),
			me
		})
	};
};
