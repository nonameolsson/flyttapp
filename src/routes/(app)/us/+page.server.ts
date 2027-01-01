import { isGone, leftToDecide } from '#lib/furniture-choice.ts';
import { loadCurrentMove } from '#lib/server/move-plan.ts';
import { fail, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { SHIPPED } from '#lib/changelog/shipped.ts';
import { applicationReadiness, papersLeft } from '#lib/finance/readiness.ts';
import { todayIn } from '#lib/queues.ts';
import { THEME_COOKIE, themeOrDefault } from '#lib/theme/theme.ts';
import { resumeSearch } from '#lib/server/search-over.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Vi (spec 7.13): one list of what the household has written about itself,
 * its things, and the app, each with its answer. What cannot be read is left
 * without one: the pages behind say what went wrong.
 */
export const load: PageServerLoad = async ({ locals, cookies }) => {
	const supabase = locals.supabase;
	const me = locals.user!.id;
	const [
		members,
		waiting,
		finances,
		checks,
		links,
		furniture,
		listed,
		current,
		places,
		queues,
		preferences,
		devices
	] = await Promise.all([
		supabase.from('profile').select('id, display_name, email').order('created_at'),
		supabase.rpc('household_waiting_members'),
		// Only what the checklist makes of it leaves the server: never the amounts.
		supabase.from('finance_profile').select('*'),
		supabase.from('application_check').select('*'),
		supabase
			.from('share_link')
			.select('id', { count: 'exact', head: true })
			.is('revoked_at', null)
			.gt('expires_at', new Date().toISOString()),
		supabase.from('furniture').select('id, choice'),
		supabase
			.from('move_item')
			.select('furniture_id, list, done_at')
			.not('furniture_id', 'is', null),
		loadCurrentMove(supabase, me),
		supabase.from('place').select('id').eq('is_default', false),
		supabase
			.from('housing_queue')
			.select('user_id, landlord_id, name, joined_on, renew_every_months, last_renewed_on'),
		supabase
			.from('user_preferences')
			.select('time_zone, alerts_paused, digest_mode')
			.eq('user_id', me)
			.single(),
		// The member's own phones and computers that get notifications.
		supabase
			.from('push_subscription')
			.select('id', { count: 'exact', head: true })
			.eq('user_id', me)
	]);
	for (const { error } of [
		members,
		waiting,
		finances,
		checks,
		links,
		furniture,
		listed,
		places,
		queues,
		preferences,
		devices
	])
		if (error) console.error('Loading a part of Vi failed', error.code, error.message);

	const today = todayIn(preferences.data?.time_zone ?? 'Europe/Stockholm');
	const readiness =
		members.data && finances.data && checks.data
			? applicationReadiness(
					members.data.map(({ id }) => id),
					finances.data,
					checks.data,
					today
				)
			: null;
	const rows = new Map((listed.data ?? []).map((item) => [item.furniture_id, item]));
	// What is sold or thrown out is no longer theirs.
	const there = furniture.data?.filter(
		({ id, choice }) =>
			!isGone(choice, rows.get(id), Boolean(current?.move?.plan) && Boolean(listed.data))
	);
	return {
		members: (members.data ?? []).map((p) => ({ id: p.id, name: p.display_name || p.email })),
		waiting: (waiting.data ?? []).length,
		readiness: readiness && papersLeft(readiness),
		/** Links to the landlord summary that still open. */
		links: links.error ? null : (links.count ?? 0),
		furniture: there?.length ?? null,
		/** How many pieces nobody has decided about, while there is a move. */
		undecided: current?.move && there ? leftToDecide(there) : 0,
		places: places.data?.length ?? null,
		queues: queues.data,
		today,
		theme: themeOrDefault(cookies.get(THEME_COOKIE)),
		latestNews: SHIPPED[0]?.name ?? '',
		alerts: preferences.data && {
			paused: preferences.data.alerts_paused,
			digestOnly: preferences.data.digest_mode === 'only',
			/** How many of the member's devices get them; null when it could not be read. */
			devices: devices.error ? null : (devices.count ?? 0)
		}
	};
};

export const actions: Actions = {
	/** "Leta igen", once the search was over (spec 7.19): Hitta is back, and opens. */
	resume: async (event) => {
		if (!(await resumeSearch(event))) return fail(500, { resumeFailed: true });
		redirect(303, resolve('/(app)'));
	}
};
