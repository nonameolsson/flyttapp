import { Chat } from '@ai-sdk/svelte';
import { DefaultChatTransport } from 'ai/ui';
import { SvelteSet } from 'svelte/reactivity';
import { browser } from '$app/env';
import { resolve } from '$app/paths';

/** One conversation on the Ask your listings page, with what the page shows of it. */
export class AskSession {
	readonly chat = new Chat({
		transport: new DefaultChatTransport({ api: resolve('/(app)/listings/ask') })
	});
	/** The question being written. */
	question = $state('');
	/** Answers whose cards are all shown, by message id. */
	readonly expanded = new SvelteSet<string>();

	clear() {
		void this.chat.stop();
		this.chat.messages = [];
		this.chat.clearError();
		this.expanded.clear();
	}
}

let kept: { owner: string; session: AskSession } | null = null;

/**
 * The member's conversation, kept in the browser's memory so that opening a
 * listing and going back does not lose it (spec 7.17). It is gone when the app
 * is closed or reloaded; signing out loads a new page, and another member or
 * household never gets it. The server's memory is shared by everyone, so there
 * each render gets an empty one.
 */
export function askSession(
	member: { id: string; household_id: string | null },
	keep = browser
): AskSession {
	if (!keep) return new AskSession();
	const owner = `${member.id} ${member.household_id}`;
	if (kept?.owner !== owner) {
		kept?.session.clear();
		kept = { owner, session: new AskSession() };
	}
	return kept.session;
}
