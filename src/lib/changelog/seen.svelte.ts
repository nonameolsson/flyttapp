// Which changelog entries this device has not seen yet (the New mark on the
// Settings tab and the Nyheter section). Kept per device in localStorage, as
// the colour scheme is: it is one person's reading, nothing the household shares.
import { browser } from '$app/env';
import { unseen } from './entries.ts';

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
		// Private mode or storage full: the mark just stays.
	}
}

class WhatsNew {
	/** How many entries are newer than the newest this device has seen. */
	count = $state(0);

	/**
	 * Counts the unseen entries. A device that has never opened the page
	 * starts from the newest entry, so a first visit marks nothing.
	 */
	follow(anchors: readonly string[]): void {
		if (!browser || anchors.length === 0) return;
		const seen = read();
		if (seen === null || !anchors.includes(seen)) {
			write(anchors[0]);
			this.count = 0;
			return;
		}
		this.count = unseen(anchors, seen).length;
	}

	/** The page was opened: returns what was new until now, and marks it all seen. */
	open(anchors: readonly string[]): string[] {
		if (!browser || anchors.length === 0) return [];
		const fresh = unseen(anchors, read());
		write(anchors[0]);
		this.count = 0;
		return fresh;
	}
}

export const whatsNew = new WhatsNew();
