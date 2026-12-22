// The unread count this tab shows, in the header and on the app's icon. In the
// browser only: on the server it would be shared by everyone.
import { resolve } from '$app/paths';
import { showAppBadge } from './app-badge.ts';

class Unread {
	count = $state(0);
	/** Counts what the pages' data said, so a slower answer never replaces it. */
	#follows = 0;

	/** The count that came with a page's data. */
	follow(count: number): void {
		this.#follows++;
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
		try {
			const response = await fetch(resolve('/api/notifications/unread'));
			if (!response.ok) return;
			const { unread } = (await response.json()) as { unread: number };
			if (follows === this.#follows) this.#show(unread);
		} catch {
			// Offline or signed out: what is shown stays.
		}
	}

	#show(count: number) {
		this.count = count;
		void showAppBadge(count);
	}
}

export const unread = new Unread();
