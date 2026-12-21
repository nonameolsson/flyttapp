import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActionCard } from './ask-actions.ts';
import { askSession } from './ask-session.svelte.ts';

const member = { id: 'member-1', household_id: 'household-1' };
const question = {
	id: 'q1',
	role: 'user' as const,
	parts: [{ type: 'text' as const, text: 'Hej' }]
};

describe('askSession', () => {
	it('gives a member the same conversation again', () => {
		const first = askSession(member, true);
		first.chat.messages = [question];
		first.expanded.add('a1');
		const again = askSession({ ...member }, true);
		expect(again).toBe(first);
		expect(again.chat.messages).toHaveLength(1);
	});

	it('never hands it to another member, or on to another household', () => {
		const first = askSession(member, true);
		first.chat.messages = [question];
		expect(askSession({ ...member, id: 'member-2' }, true).chat.messages).toEqual([]);
		expect(first.chat.messages).toEqual([]);

		askSession(member, true).chat.messages = [question];
		expect(askSession({ ...member, household_id: 'household-2' }, true).chat.messages).toEqual([]);
	});

	it('keeps nothing on the server, where memory is shared', () => {
		askSession(member, false).chat.messages = [question];
		expect(askSession(member, false).chat.messages).toEqual([]);
	});

	it('starts over', () => {
		const session = askSession(member, true);
		session.chat.messages = [question];
		session.expanded.add('a1');
		session.clear();
		expect(session.chat.messages).toEqual([]);
		expect(session.expanded.size).toBe(0);
	});
});

describe('saving a suggested change', () => {
	const action: ActionCard = {
		toolCallId: 'call-1',
		state: 'waiting',
		preview: {} as ActionCard['preview'],
		input: {},
		listingId: 'listing-1',
		change: { name: 'set_status', status: 'saved' }
	};

	afterEach(() => vi.unstubAllGlobals());

	it('says when it got no word that the change was saved', async () => {
		vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
		const session = askSession(member, false);
		const saving = session.save(action);
		expect(session.working).toBe(true);
		await saving;
		expect(session.working).toBe(false);
		expect(session.attempts.get('call-1')).toBe('unsaved');
	});

	it('leaves a chat that was started over meanwhile alone', async () => {
		vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ saved: true })));
		const session = askSession(member, false);
		const saving = session.save(action);
		session.clear();
		await saving;
		expect(session.attempts.size).toBe(0);
		expect(session.chat.messages).toEqual([]);
	});
});
