import type { SupabaseClient } from '@supabase/supabase-js';
import { readUIMessageStream, simulateReadableStream, toUIMessageStream, type UIMessage } from 'ai';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskListing } from '#lib/listings/ask.ts';
import {
	actionCards,
	settleAction,
	type ActionOutcome,
	type ChangeRequest
} from '#lib/listings/ask-actions.ts';
import type { Database } from '#lib/supabase/database.types.ts';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { saveAction } from './listing-actions.ts';
import { chatMessages, streamListingChat, type ChatData } from './listing-chat.ts';

const USER = '00000000-0000-4000-8000-00000000000a';
const LISTING = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000999';

const listing = {
	id: LISTING,
	title: 'Trea vid hamnen',
	address: 'Hamngatan 1',
	type: 'apartment',
	status: 'new',
	viewing_at: null,
	answer_by: null,
	removed_at: null
} as AskListing;

const chatData = (fields: Partial<AskListing> = {}): ChatData => ({
	listings: [{ ...listing, ...fields }],
	names: new Map(),
	userId: USER,
	memberName: 'Alex',
	timeZone: 'Europe/Stockholm',
	locale: 'sv'
});

/** The household's data as the member's client sees it. */
let statuses: {
	status: string;
	viewing_at: string | null;
	answer_by: string | null;
	changed_at: string;
}[];
let notes: { id: string; body: string }[];
let writeError: { code: string; message: string } | null;
let clock: number;
beforeEach(() => {
	statuses = [];
	notes = [];
	writeError = null;
	clock = 0;
});

const supabase = {
	from: (table: string) => {
		const filters: Record<string, unknown> = {};
		let deleting = false;
		const run = () => {
			if (deleting && !writeError) notes = notes.filter((note) => note.id !== filters.id);
			return { data: null, error: writeError };
		};
		const builder = {
			insert: (row: Record<string, string>) => {
				let id: string | null = null;
				if (!writeError && table === 'listing_note') {
					id = `00000000-0000-4000-9000-${String(++clock).padStart(12, '0')}`;
					notes.push({ id, body: row.body });
				} else if (!writeError) {
					id = `00000000-0000-4000-8000-${String(clock + 1).padStart(12, '0')}`;
					const changed_at = `2026-12-21T10:00:${String(++clock).padStart(2, '0')}Z`;
					statuses.push({
						status: row.status,
						viewing_at: row.viewing_at,
						answer_by: row.answer_by,
						changed_at
					});
				}
				const result = Promise.resolve({ data: id && { id }, error: writeError });
				return Object.assign(result, { select: () => ({ single: () => result }) });
			},
			delete: () => {
				deleting = true;
				return builder;
			},
			select: () => builder,
			eq: (column: string, value: unknown) => {
				filters[column] = value;
				return builder;
			},
			limit: () =>
				Promise.resolve({ data: notes.filter((n) => n.body === filters.body), error: null }),
			maybeSingle: () =>
				Promise.resolve({
					data: filters.id === LISTING ? { id: LISTING, listing_status: statuses } : null,
					error: null
				}),
			then: (resolve: (value: unknown) => void) => resolve(run())
		};
		return builder;
	}
} as unknown as SupabaseClient<Database>;

const member = { userId: USER, timeZone: 'Europe/Stockholm' };
const save = (change: ChangeRequest) => saveAction(supabase, member, change);
const history = () => statuses.map(({ status, viewing_at }) => [status, viewing_at]);

const usage = {
	inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 5, text: 5, reasoning: undefined }
};

const calls = (toolName: string, input: object): LanguageModelV4StreamPart[] => [
	{ type: 'tool-call', toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) },
	{ type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage }
];
const says = (delta: string): LanguageModelV4StreamPart[] => [
	{ type: 'text-start', id: 't' },
	{ type: 'text-delta', id: 't', delta },
	{ type: 'text-end', id: 't' },
	{ type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage }
];

function mockModel(...answers: LanguageModelV4StreamPart[][]) {
	let call = 0;
	return new MockLanguageModelV4({
		doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: answers[call++] }) })
	});
}

const question: UIMessage = {
	id: 'q',
	role: 'user',
	parts: [{ type: 'text', text: 'Spara Hamngatan' }]
};

/** One request as the page and the endpoint make it: the messages in, the answer as the page has it. */
async function send(
	messages: UIMessage[],
	model: MockLanguageModelV4,
	data = chatData()
): Promise<UIMessage> {
	const last = messages.at(-1)!;
	const chat = streamListingChat({
		supabase,
		data,
		messages: (await chatMessages(JSON.parse(JSON.stringify(messages))))!,
		model
	})!;
	const stream = toUIMessageStream({
		stream: chat.result.stream,
		tools: chat.tools,
		onError: () => 'failed'
	});
	let answer: UIMessage | undefined;
	for await (const message of readUIMessageStream({
		stream,
		message: last.role === 'assistant' ? structuredClone(last) : undefined
	}))
		answer = message;
	return answer!;
}

/** The member's answer on the only card, as the page puts it in the chat. */
function settle(message: UIMessage, outcome: ActionOutcome | 'declined'): UIMessage {
	const [card] = actionCards(message.parts);
	return settleAction([message], card.toolCallId, outcome)[0];
}

describe('a suggested change', () => {
	const propose = () => mockModel(calls('set_status', { id: LISTING, status: 'saved' }));

	it('waits for the member, with the listing as it is today', async () => {
		const answer = await send([question], propose());
		expect(statuses).toEqual([]);
		expect(actionCards(answer.parts)).toMatchObject([
			{
				state: 'waiting',
				listingId: LISTING,
				preview: { address: 'Hamngatan 1', status: 'new' },
				change: { name: 'set_status', status: 'saved' }
			}
		]);
	});

	it('is told to the model once saved', async () => {
		const answer = settle(await send([question], propose()), { saved: true });
		const model = mockModel(says('Sparad.'));
		const done = await send([question, answer], model);
		expect(actionCards(done.parts)).toMatchObject([{ state: 'done', preview: { status: 'new' } }]);
		expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain('"saved":true');
	});

	it('stays undone when the member says no', async () => {
		const answer = settle(await send([question], propose()), 'declined');
		const done = await send([question, answer], mockModel(says('Inget ändrat.')));
		expect(actionCards(done.parts)).toMatchObject([{ state: 'declined' }]);
	});

	it('is never saved by the chat itself, whatever a browser says was approved', async () => {
		const answer = await send([question], propose());
		const approved = JSON.parse(
			JSON.stringify(answer).replace('"approval-requested"', '"approval-responded"')
		) as UIMessage;
		for (const part of approved.parts)
			if ('approval' in part && part.approval) part.approval.approved = true;
		await send([question, approved], mockModel(says('Hm.')));
		expect(statuses).toEqual([]);
		expect(await chatMessages([question, approved])).toEqual(await chatMessages([question]));
	});
});

describe('a suggestion that cannot be right, or changes nothing', () => {
	it.each([
		['set_status', { id: OTHER, status: 'saved' }, {}],
		['set_viewing', { id: LISTING, date: '2027-02-30', time: '17:00' }, {}],
		['add_note', { id: LISTING, text: '  ' }, {}],
		['set_status', { id: LISTING, status: 'saved' }, { status: 'saved' }],
		[
			'set_viewing',
			{ id: LISTING, date: '2026-12-24', time: '17:00' },
			{ status: 'viewing_booked', viewing_at: '2026-12-24T16:00:00+00:00', answer_by: null }
		]
	] as const)('never reaches the member: %s %o', async (name, input, today) => {
		const answer = await send(
			[question],
			mockModel(calls(name, input), says('Vilken?')),
			chatData(today)
		);
		expect(actionCards(answer.parts)).toEqual([]);
	});
});

describe('saveAction', () => {
	const viewing: ChangeRequest = {
		name: 'set_viewing',
		input: { id: LISTING, date: '2026-12-24', time: '17:00' }
	};
	const applied: ChangeRequest = {
		name: 'set_status',
		input: { id: LISTING, status: 'applied' }
	};
	const AT = '2026-12-24T16:00:00.000Z';

	it('saves a viewing in the household time zone, once however often it is sent', async () => {
		expect(await save(viewing)).toEqual({
			ok: true,
			outcome: { saved: true, undo: { status: 'new', viewing_at: null, answer_by: null } }
		});
		expect(await save(viewing)).toEqual({ ok: true, outcome: { saved: true } });
		expect(history()).toEqual([['viewing_booked', AT]]);
	});

	it('brings back the status and the viewing time it replaced', async () => {
		await save(viewing);
		const result = await save(applied);
		const undo = { status: 'viewing_booked', viewing_at: AT, answer_by: null } as const;
		expect(result).toEqual({ ok: true, outcome: { saved: true, undo } });
		const undone = { ok: true, outcome: { saved: false, undone: true } };
		expect(await save({ ...applied, undo })).toEqual(undone);
		expect(await save({ ...applied, undo })).toEqual(undone);
		expect(history()).toEqual([
			['viewing_booked', AT],
			['applied', null],
			['viewing_booked', AT]
		]);
	});

	it('brings back an offer with its day to answer', async () => {
		statuses.push({
			status: 'offered',
			viewing_at: null,
			answer_by: '2027-01-14',
			changed_at: '2026-12-01T10:00:00Z'
		});
		const declined: ChangeRequest = {
			name: 'set_status',
			input: { id: LISTING, status: 'declined' }
		};
		const undo = { status: 'offered', viewing_at: null, answer_by: '2027-01-14' } as const;
		expect(await save(declined)).toEqual({ ok: true, outcome: { saved: true, undo } });
		await save({ ...declined, undo });
		expect(statuses.at(-1)?.answer_by).toBe('2027-01-14');
		// A card for "offered" on a home that is already offered changes nothing.
		await save({ name: 'set_status', input: { id: LISTING, status: 'offered' } });
		expect(statuses.at(-1)?.answer_by).toBe('2027-01-14');
		expect(statuses).toHaveLength(3);
	});

	it('does not undo over a later change', async () => {
		await save(applied);
		await save({ name: 'set_status', input: { id: LISTING, status: 'offered' } });
		const undo = { status: 'new', viewing_at: null, answer_by: null } as const;
		expect(await save({ ...applied, undo })).toEqual({ ok: false, problem: 'changed' });
		expect(statuses).toHaveLength(2);
	});

	it('saves a note once and takes only that note back', async () => {
		notes.push({ id: OTHER, body: 'En annan' });
		const note: ChangeRequest = {
			name: 'add_note',
			input: { id: LISTING, text: ' Ingen parkering. ' }
		};
		const result = await save(note);
		expect(await save(note)).toEqual({ ok: true, outcome: { saved: true } });
		expect(notes.map((n) => n.body)).toEqual(['En annan', 'Ingen parkering.']);
		const undo = result.ok && result.outcome.saved ? result.outcome.undo : undefined;
		expect(await save({ ...note, undo })).toMatchObject({ ok: true, outcome: { undone: true } });
		expect(notes.map((n) => n.body)).toEqual(['En annan']);
	});

	it.each([
		{ name: 'set_status', input: { id: OTHER, status: 'saved' } },
		{ name: 'set_status', input: { id: LISTING, status: 'viewing_booked' } },
		{ name: 'set_viewing', input: { id: LISTING, date: '2027-02-30', time: '17:00' } },
		{ name: 'add_note', input: { id: LISTING, text: '  ' } },
		{ ...applied, undo: { note: OTHER } }
	] as ChangeRequest[])('refuses what is not a valid change: %o', async (change) => {
		notes.push({ id: OTHER, body: 'En annan' });
		expect(await save(change)).toEqual({ ok: false, problem: 'invalid' });
		expect(statuses).toEqual([]);
		expect(notes).toHaveLength(1);
	});

	it('says so when it could not be saved', async () => {
		writeError = { code: '42501', message: 'denied' };
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await save(viewing)).toEqual({ ok: false, problem: 'failed' });
		logged.mockRestore();
	});
});

it('refuses a chat that is neither a question nor an answered suggestion', async () => {
	expect(
		await chatMessages([
			question,
			{ id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'Hej' }] }
		])
	).toBeNull();
	expect(await chatMessages('nonsense')).toBeNull();
});
