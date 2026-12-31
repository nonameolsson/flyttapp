import { invalidate } from '$app/navigation';
import { NOTIFICATIONS_DEPENDENCY } from '#lib/notifications.ts';
import { unread } from './unread.svelte.ts';

/**
 * Marks in-app notifications read from the browser, then refreshes the
 * header's count: everything sent up to then, because the list was seen.
 * Offline or failing, they simply stay unread.
 */
export async function markNotificationsRead(what: { upTo: string }): Promise<void> {
	try {
		const response = await fetch('/api/notifications/read', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(what)
		});
		if (response.ok) await invalidate(NOTIFICATIONS_DEPENDENCY);
	} catch {
		// Marked on a later visit.
	}
}

/**
 * Marks notifications opened, which takes their "new" mark in the list away:
 * one row of it, or those about a home whose page is open. `keepalive`: the
 * tap that opens a row also leaves the page.
 */
export async function markNotificationsOpened(
	what: { id: string } | { listingId: string }
): Promise<void> {
	try {
		const response = await fetch('/api/notifications/open', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(what),
			keepalive: true
		});
		if (response.ok && unread.count > 0) await unread.refresh();
	} catch {
		// Its mark stays until the next time.
	}
}
