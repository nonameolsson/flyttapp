import type { SupabaseClient } from '@supabase/supabase-js';
import type { Notice } from '#lib/alerts.ts';
import type { Database } from '#lib/supabase/database.types.ts';

/**
 * The in-app notification list (spec 7.4, 7.7): every alert and reminder the
 * hourly run delivers is kept, so a member can read it again after the push
 * is gone. A failure here is logged and never stops the push itself.
 */

/** How long notifications are kept. */
export const NOTIFICATION_RETENTION_DAYS = 90;

/** Records notices that reached at least one of the member's devices. */
export async function recordNotifications(
	admin: SupabaseClient<Database>,
	userId: string,
	notices: Notice[],
	now: Date
): Promise<void> {
	if (notices.length === 0) return;
	const { error } = await admin.from('notification').insert(
		notices.map((notice) => ({
			user_id: userId,
			kind: notice.kind,
			listing_id: notice.listingId,
			title: notice.title,
			body: notice.body,
			url: notice.url,
			created_at: now.toISOString()
		}))
	);
	if (error) console.error('Recording notifications failed', error);
}

/** Deletes notifications older than the retention period. */
export async function pruneNotifications(
	admin: SupabaseClient<Database>,
	now = new Date()
): Promise<{ pruned: number } | { error: string }> {
	const cutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
	const { error, count } = await admin
		.from('notification')
		.delete({ count: 'exact' })
		.lt('created_at', cutoff.toISOString());
	if (error) {
		console.error('Pruning old notifications failed', error);
		return { error: error.message };
	}
	return { pruned: count ?? 0 };
}
