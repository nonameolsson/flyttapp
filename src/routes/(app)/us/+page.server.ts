import { SHIPPED } from '#lib/changelog/shipped.ts';
import { applicationReadiness } from '#lib/finance/readiness.ts';
import { nextRenewal, queueState, todayIn } from '#lib/queues.ts';
import type { PageServerLoad } from './$types';

/**
 * Vi (spec 7.13): one list of what the household has written about itself,
 * its things, and the app, each with its answer. What cannot be read is left
 * without one: the pages behind say what went wrong.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const supabase = locals.supabase;
	const me = locals.user!.id;
	const [members, waiting, finances, checks, furniture, places, queues, preferences] =
		await Promise.all([
			supabase.from('profile').select('id, display_name, email').order('created_at'),
			supabase.rpc('household_waiting_members'),
			// Only what the checklist makes of it leaves the server: never the amounts.
			supabase.from('finance_profile').select('*'),
			supabase.from('application_check').select('*'),
			supabase.from('furniture').select('id'),
			supabase.from('place').select('id').eq('is_default', false),
			supabase
				.from('housing_queue')
				.select('id, joined_on, renew_every_months, last_renewed_on')
				.eq('user_id', me),
			supabase
				.from('user_preferences')
				.select('time_zone, alerts_paused, digest_mode')
				.eq('user_id', me)
				.single()
		]);
	for (const { error } of [
		members,
		waiting,
		finances,
		checks,
		furniture,
		places,
		queues,
		preferences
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
	const renewals = (queues.data ?? []).flatMap((queue) => {
		const on = nextRenewal(queue);
		return on ? [{ on, state: queueState(queue, today) }] : [];
	});
	return {
		members: (members.data ?? []).map((p) => p.display_name || p.email),
		waiting: (waiting.data ?? []).length,
		readiness: readiness && { done: readiness.done, total: readiness.total },
		furniture: furniture.data?.length ?? null,
		places: places.data?.length ?? null,
		queues: queues.data?.length ?? null,
		renewal: renewals.sort((a, b) => a.on.localeCompare(b.on))[0] ?? null,
		latestNews: SHIPPED[0]?.name ?? '',
		alerts: preferences.data && {
			paused: preferences.data.alerts_paused,
			digestOnly: preferences.data.digest_mode === 'only'
		}
	};
};
