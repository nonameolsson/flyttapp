/**
 * Whether the member has opened Flytten for this move on this device (spec
 * 7.19): until then its tab has a mark, as nobody asked for it. In the browser only.
 */
const key = (userId: string) => `move-tab-seen:${userId}`;

class TabSeen {
	#home = $state<string | null>(null);
	/** Nothing is marked before it is read, or when it cannot be kept. */
	#read = $state(false);

	read(userId: string): void {
		try {
			this.#home = localStorage.getItem(key(userId));
			this.#read = true;
		} catch {
			// Storage off: a mark would never go away.
		}
	}

	isNew(home: string): boolean {
		return this.#read && this.#home !== home;
	}

	opened(userId: string, home: string): void {
		this.#home = home;
		try {
			localStorage.setItem(key(userId), home);
		} catch {
			// Storage off: nothing was marked.
		}
	}
}

export const tabSeen = new TabSeen();
