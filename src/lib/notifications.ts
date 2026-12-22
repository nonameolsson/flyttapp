import { m } from '#lib/paraglide/messages.js';
import type { NotificationRow } from '#lib/supabase/database.types.ts';

/**
 * The in-app notification list (spec 7.4, 7.7): every alert and reminder the
 * hourly run delivers, kept so it can be read after the push is dismissed.
 */

/** Notifications shown on the page, newest first. */
export const NOTIFICATION_PAGE_SIZE = 100;

/** The event the layout depends on for the unread count. */
export const NOTIFICATIONS_DEPENDENCY = 'app:notifications';

/** The event the list itself depends on, for one that arrives while it is open. */
export const NOTIFICATION_LIST_DEPENDENCY = 'app:notification-list';

export type NotificationItem = Pick<
	NotificationRow,
	'id' | 'kind' | 'listing_id' | 'title' | 'body' | 'url' | 'created_at' | 'read_at' | 'opened_at'
>;

/** The calendar day (YYYY-MM-DD) of an instant in a time zone. */
export function dayOf(instant: string, timeZone: string): string {
	return new Date(instant).toLocaleDateString('en-CA', { timeZone });
}

export type NotificationDay<T> = { day: string; items: T[] };

/**
 * Groups notifications (newest first) by the day they were sent in the
 * member's time zone, keeping their order.
 */
export function groupByDay<T extends { created_at: string }>(
	items: T[],
	timeZone: string
): NotificationDay<T>[] {
	const days: NotificationDay<T>[] = [];
	for (const item of items) {
		const day = dayOf(item.created_at, timeZone);
		const last = days.at(-1);
		if (last?.day === day) last.items.push(item);
		else days.push({ day, items: [item] });
	}
	return days;
}

/** The text that names the inbox link in the header, with its unread count. */
export function inboxLabel(unread: number): string {
	return unread > 0 ? m.notifications_link_unread({ count: unread }) : m.notifications_title();
}

/** The count on the header's bell: at most "9+". */
export function unreadBadge(unread: number): string | null {
	if (unread <= 0) return null;
	return unread > 9 ? '9+' : String(unread);
}

/**
 * Only an in-app path may be followed from a notification. The database
 * checks this too; this keeps a bad row from becoming a link to another site.
 */
export function safeNotificationPath(url: string): string {
	return url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : '/';
}
