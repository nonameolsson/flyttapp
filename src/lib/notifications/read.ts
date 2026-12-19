import { invalidate } from '$app/navigation';
import { NOTIFICATIONS_DEPENDENCY } from '#lib/notifications.ts';

/**
 * Marks in-app notifications read from the browser, then refreshes the
 * header's count. `{ upTo }` marks everything sent up to then (the list was
 * seen); `{ listingId }` marks those about one listing (it was opened).
 * Offline or failing, they simply stay unread.
 */
export async function markNotificationsRead(
	what: { upTo: string } | { listingId: string }
): Promise<void> {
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
