import type { SupabaseClient } from '@supabase/supabase-js';
import { countOverdue, todayIn } from '#lib/queues.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * How many of the member's own queues should have been renewed already, for
 * the mark on Vi (spec 7.14). The other member has their own mark. A nicety:
 * 0 when it could not be read, as the reminders are sent all the same.
 */
export async function countLateQueues(
	supabase: SupabaseClient<Database>,
	userId: string,
	now = new Date()
): Promise<number> {
	const [queues, preferences] = await Promise.all([
		supabase
			.from('housing_queue')
			.select('joined_on, renew_every_months, last_renewed_on')
			.eq('user_id', userId)
			.not('renew_every_months', 'is', null),
		supabase.from('user_preferences').select('time_zone').eq('user_id', userId).maybeSingle()
	]);
	if (queues.error) {
		console.error('Counting overdue queues failed', queues.error.message);
		return 0;
	}
	return countOverdue(queues.data, todayIn(preferences.data?.time_zone ?? 'Europe/Stockholm', now));
}
