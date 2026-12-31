// The unread count this tab shows, in the header and on the app's icon. In the
// browser only: on the server it would be shared by everyone.
import { resolve } from '$app/paths';
import { showAppBadge } from './app-badge.ts';

/** Moving between pages asks for the count again when it is older than this. */
const OLD_MS = 60_000;

class Unread {
	count = $state(0);
	/** Counts what the pages' data said, so a slower answer never replaces it. */
	#follows = 0;
	/** When the count was last heard or asked for. */
	#at = 0;

	/** The count that came with a page's data. */
	follow(count: number): void {
		this.#follows++;
		this.#at = Date.now();
		this.#show(count);
	}

	/**
	 * Asks the server again when the app comes back on screen: a phone keeps it
	 * open for days, and a push may have come or another device read the list
	 * meanwhile. Not through SvelteKit, which would reset forms being filled in
	 * and shows its error page without reception.
	 */
	async refresh(): Promise<void> {
		const follows = this.#follows;
		this.#at = Date.now();
		try {
			const response = await fetch(resolve('/api/notifications/unread'));
			if (!response.ok) return;
			const { unread } = (await response.json()) as { unread: number };
			if (follows === this.#follows) this.#show(unread);
		} catch {
			// Offline or signed out: what is shown stays.
		}
	}

	/** While the app is in use, where the layout's data is not loaded again. */
	refreshIfOld(): void {
		if (Date.now() - this.#at >= OLD_MS) void this.refresh();
	}

	#show(count: number) {
		this.count = count;
		void showAppBadge(count);
	}
}

export const unread = new Unread();
