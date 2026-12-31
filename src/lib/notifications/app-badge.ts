/**
 * The number on the installed app's icon (spec 7.4), through the Badging API:
 * iPhone and iPad (the home screen app, with notifications allowed) and
 * installed apps on computers. Android has no such number; it puts its own dot
 * on the icon while a notification is waiting. Shared by the pages and the
 * service worker.
 */

type Badging = {
	setAppBadge?: (count?: number) => Promise<void>;
	clearAppBadge?: () => Promise<void>;
};

/** Shows the count on the icon, or nothing at 0. Does nothing where it is not supported. */
export async function showAppBadge(count: number, on: Badging = navigator): Promise<void> {
	try {
		if (count > 0) await on.setAppBadge?.(count);
		else await on.clearAppBadge?.();
	} catch {
		// Not installed, or not allowed: there is no icon to put it on.
	}
}
