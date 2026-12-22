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
			change_id: notice.changeId ?? null,
			...(notice.noteId && { note_id: notice.noteId }),
			title: notice.title,
			body: notice.body,
			url: notice.url,
			created_at: now.toISOString()
		}))
	);
	if (error) console.error('Recording notifications failed', error);
}

/** How many notifications a member has not read, or null when it cannot be said. */
export async function countUnread(
	supabase: SupabaseClient<Database>,
	userId: string
): Promise<number | null> {
	const { count, error } = await supabase
		.from('notification')
		.select('id', { count: 'exact', head: true })
		.eq('user_id', userId)
		.is('read_at', null);
	if (error) console.error('Counting unread notifications failed', error.message);
	return error ? null : count;
}

/**
 * The member's unread count once these notices are in their list, which is
 * after a device has received them (`recordNotifications()`).
 */
export async function unreadWith(
	admin: SupabaseClient<Database>,
	userId: string,
	notices: Notice[]
): Promise<number | null> {
	const unread = await countUnread(admin, userId);
	return unread === null ? null : unread + notices.length;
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
