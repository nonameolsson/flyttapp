// The unread count this tab shows, in the header and on the app's icon, and how
// many homes have something to do today, for the mark on På gång, how many queues
// are overdue, for the one on Vi, and the move that Flytten is about. In the browser only: on the server it would be shared by everyone.
import { resolve } from '$app/paths';
import type { MoveTab } from '#lib/server/move-plan.ts';
import { showAppBadge } from './app-badge.ts';

/** Moving between pages asks for the count again when it is older than this. */
const OLD_MS = 60_000;

class Unread {
	count = $state(0);
	/** Homes with something to do today (spec 7.3): another day, another number. */
	dueToday = $state(0);
	/** The member's own queues that should have been renewed already (spec 7.14). */
	lateQueues = $state(0);
	/** The move there is a tab for (spec 7.19): the other member may just have signed. */
	move = $state.raw<MoveTab | null>(null);
	/** Counts what the pages' data said, so a slower answer never replaces it. */
	#follows = 0;
	/** When the count was last heard or asked for. */
	#at = 0;

	/** The counts that came with a page's data. */
	follow(
		count: number,
		dueToday: number,
		lateQueues: number,
		move: MoveTab | null | undefined
	): void {
		this.#follows++;
		this.#at = Date.now();
		this.#show(count);
		this.dueToday = dueToday;
		this.lateQueues = lateQueues;
		if (move !== undefined) this.move = move;
		// It could not be read: the tab shown stays, and the server is asked once more.
		else void this.refresh();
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
			const { unread, dueToday, lateQueues, move } = (await response.json()) as {
				unread: number;
				dueToday: number;
				lateQueues: number;
				/** Left out when it could not be read. */
				move?: MoveTab | null;
			};
			if (follows !== this.#follows) return;
			this.#show(unread);
			this.dueToday = dueToday;
			this.lateQueues = lateQueues;
			if (move !== undefined) this.move = move;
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
