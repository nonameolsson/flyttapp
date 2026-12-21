import { Chat } from '@ai-sdk/svelte';
import { DefaultChatTransport } from 'ai/ui';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { browser } from '$app/env';
import { resolve } from '$app/paths';
import {
	actionCards,
	endsWithAnsweredAction,
	parseOutcome,
	settleAction,
	type ActionCard,
	type ActionOutcome,
	type ActionProgress,
	type ActionUndo,
	type ChangeRequest
} from '#lib/listings/ask-actions.ts';

/** A change that has not been answered by then counts as lost. */
const CHANGE_TIMEOUT_MS = 15_000;

/**
 * One conversation on the Ask your listings page, with what the page shows of
 * it. Saving a change belongs here rather than to the page, so a save in
 * flight finishes also when the member goes to a listing meanwhile.
 */
export class AskSession {
	readonly chat = new Chat({
		transport: new DefaultChatTransport({ api: resolve('/(app)/listings/ask') })
	});
	/** The question being written. */
	question = $state('');
	/** Answers whose cards are all shown, by message id. */
	readonly expanded = new SvelteSet<string>();
	/**
	 * Each change being saved or undone, and those that did not get through, by
	 * tool call; what came of the rest is in the chat itself.
	 */
	readonly attempts = new SvelteMap<string, ActionProgress>();

	get busy(): boolean {
		return this.chat.status === 'submitted' || this.chat.status === 'streaming';
	}

	get working(): boolean {
		return [...this.attempts.values()].some(
			(attempt) => attempt === 'saving' || attempt === 'undoing'
		);
	}

	/**
	 * The last answer's suggested changes. Asking something else instead of
	 * answering them leaves them undone.
	 */
	get actions(): ActionCard[] {
		const last = this.chat.messages.at(-1);
		return last?.role === 'assistant' ? actionCards(last.parts) : [];
	}

	/** Saves an approved change at once. Trying again is safe: the server saves it once. */
	async save(action: ActionCard) {
		this.attempts.set(action.toolCallId, 'saving');
		const outcome = await sendChange({ name: action.change.name, input: action.input });
		if (!this.attempts.has(action.toolCallId)) return; // started over meanwhile
		if (typeof outcome === 'string') {
			this.attempts.set(action.toolCallId, 'unsaved');
			return;
		}
		this.attempts.delete(action.toolCallId);
		this.settle(action, outcome);
	}

	async takeBack(action: ActionCard, undo: ActionUndo) {
		this.attempts.set(action.toolCallId, 'undoing');
		const outcome = await sendChange({ name: action.change.name, input: action.input, undo });
		if (!this.attempts.has(action.toolCallId)) return; // started over meanwhile
		if (typeof outcome === 'string') {
			this.attempts.set(action.toolCallId, outcome === 'refused' ? 'changed_since' : 'not_undone');
			return;
		}
		this.attempts.delete(action.toolCallId);
		this.chat.messages = settleAction(this.chat.messages, action.toolCallId, outcome);
	}

	/**
	 * Puts the member's answer to a card in the chat. Once the last answer's
	 * cards all have one, the model goes on from there; the changes themselves
	 * are saved by then, whatever happens to its words.
	 */
	settle(action: ActionCard, outcome: ActionOutcome | 'declined') {
		const { chat } = this;
		chat.messages = settleAction(chat.messages, action.toolCallId, outcome);
		const isLast = this.actions.some((card) => card.toolCallId === action.toolCallId);
		if (isLast && !this.busy && endsWithAnsweredAction(chat.messages)) void chat.sendMessage();
	}

	/** Goes on after an answered card instead of asking again, so nothing is suggested twice. */
	retry() {
		if (endsWithAnsweredAction(this.chat.messages)) void this.chat.sendMessage();
		else void this.chat.regenerate();
	}

	clear() {
		void this.chat.stop();
		this.chat.messages = [];
		this.chat.clearError();
		this.expanded.clear();
		this.attempts.clear();
	}
}

/** Sends a change to save or undo: what came of it, or why nothing did. */
async function sendChange(change: ChangeRequest): Promise<ActionOutcome | 'refused' | 'lost'> {
	try {
		const response = await fetch(resolve('/(app)/listings/ask/changes'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(change),
			// Goes through even when the member leaves right after the tap.
			keepalive: true,
			signal: AbortSignal.timeout(CHANGE_TIMEOUT_MS)
		});
		if (!response.ok) return response.status === 409 ? 'refused' : 'lost';
		return parseOutcome(await response.json()) ?? 'lost';
	} catch {
		return 'lost';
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
