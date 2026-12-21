import { describe, expect, it } from 'vitest';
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
