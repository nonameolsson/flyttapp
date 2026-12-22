// Which changelog entries the member has not seen yet (the New mark on the
// Settings tab and the Nyheter section, spec 7.16). The newest entry seen is
// saved on the account (profile.changelog_seen), so reading Nyheter on one
// device clears the mark on the others. Used in the browser only.
import { resolve } from '$app/paths';
import { newestSeen, unseen } from './entries.ts';

/**
 * What this device has seen and the account does not know yet: a save that did
 * not get through, or what the app kept per device before the account held it.
 */
const KEY = 'flyttapp:changelog-seen';

function read(): string | null {
	try {
		return localStorage.getItem(KEY);
	} catch {
		return null;
	}
}

function write(anchor: string): void {
	try {
		localStorage.setItem(KEY, anchor);
	} catch {
		// Private mode or storage full: the save is only tried now.
	}
}

function forget(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// Nothing was kept.
	}
}

export class WhatsNew {
	/** How many entries are newer than the newest the member has seen. */
	count = $state(0);
	/** The newest entry seen, as far as this tab knows: page data may be older. */
	#seen: string | null = null;
	/** What was last sent to the account, so the same thing is not sent twice. */
	#sent: string | null = null;

	/**
	 * Counts the unseen entries, from what the account has (`account`) and what
	 * this device has. A member who has never opened the page starts from the
	 * newest entry, so a first visit marks nothing.
	 */
	follow(anchors: readonly string[], account: string | null): void {
		if (anchors.length === 0) return;
		const seen = newestSeen(anchors, [this.#seen, account, read()]) ?? anchors[0];
		this.#seen = seen;
		this.count = unseen(anchors, seen).length;
		if (seen === account) forget();
		else void this.#save(seen);
	}

	/** The page was opened: returns what was new until now, and marks it all seen. */
	open(anchors: readonly string[], account: string | null): string[] {
		if (anchors.length === 0) return [];
		const fresh = unseen(anchors, newestSeen(anchors, [this.#seen, account, read()]));
		this.#seen = anchors[0];
		this.count = 0;
		if (account !== anchors[0]) void this.#save(anchors[0]);
		return fresh;
	}

	/**
	 * Asks the account again when the app comes back on screen, if something is
	 * marked: another device may have opened the page meanwhile.
	 */
	async refresh(): Promise<void> {
		if (this.count === 0) return;
		try {
			const response = await fetch(resolve('/api/changelog-seen'));
			if (!response.ok) return;
			const { anchors, seen } = (await response.json()) as {
				anchors: string[];
				seen: string | null;
			};
			this.follow(anchors, seen);
		} catch {
			// Offline or signed out: the mark stays.
		}
	}

	/** Kept on the device until the account has it; the next visit tries again. */
	async #save(anchor: string): Promise<void> {
		if (this.#sent === anchor) return;
		this.#sent = anchor;
		write(anchor);
		try {
			const response = await fetch(resolve('/api/changelog-seen'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ anchor }),
				// The app may be closed right after the page was opened.
				keepalive: true
			});
			if (!response.ok) throw new Error(String(response.status));
			if (read() === anchor) forget();
		} catch {
			if (this.#sent === anchor) this.#sent = null;
		}
	}
}

export const whatsNew = new WhatsNew();

/** Signing out: the next person on this device has their own account's mark. */
export const forgetChangelogSeen = forget;
