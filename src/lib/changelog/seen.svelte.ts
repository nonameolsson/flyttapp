// Which changelog entries the member has not seen yet (the New mark on the
// Vi tab and the Nyheter section, spec 7.16). The newest entry seen is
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
	/** The count is known: false on the server and until the app has started. */
	ready = $state(false);
	/** The newest entry seen, as far as this tab knows: page data may be older. */
	#seen: string | null = null;
	/** What was unread when the page was opened: stamped for as long as the app is open. */
	#fresh: readonly string[] = [];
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
		this.ready = true;
		if (seen === account) forget();
		else void this.#save(seen);
	}

	/**
	 * What to stamp as unread, newest first, before the page has been opened. On
	 * the server and while hydrating it goes by the account alone.
	 */
	fresh(anchors: readonly string[], account: string | null): string[] {
		const now = unseen(anchors, newestSeen(anchors, [this.#seen, account]));
		return anchors.filter((anchor) => this.#fresh.includes(anchor) || now.includes(anchor));
	}

	/**
	 * The page was opened: marks it all seen, and returns what to stamp as
	 * unread: what was new until now, and what was when it was opened before.
	 */
	open(anchors: readonly string[], account: string | null): string[] {
		if (anchors.length === 0) return [];
		const now = unseen(anchors, newestSeen(anchors, [this.#seen, account, read()]));
		this.#fresh = anchors.filter((anchor) => this.#fresh.includes(anchor) || now.includes(anchor));
		this.#seen = anchors[0];
		this.count = 0;
		if (account !== anchors[0]) void this.#save(anchors[0]);
		return [...this.#fresh];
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
