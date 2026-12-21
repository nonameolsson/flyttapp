import type { SupabaseClient } from '@supabase/supabase-js';
import { readUIMessageStream, simulateReadableStream, toUIMessageStream, type UIMessage } from 'ai';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskListing } from '#lib/listings/ask.ts';
import { actionCards } from '#lib/listings/ask-actions.ts';
import type { Database } from '#lib/supabase/database.types.ts';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { chatMessages, streamListingChat, type ChatData } from './listing-chat.ts';

const USER = '00000000-0000-4000-8000-00000000000a';
const LISTING = '00000000-0000-4000-8000-000000000001';

const listing = {
	id: LISTING,
	title: 'Trea vid hamnen',
	address: 'Hamngatan 1',
	type: 'apartment',
	status: 'new',
	viewing_at: null,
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

/** Rows inserted through the member's client, by table. */
let inserted: [string, Record<string, unknown>][];
let insertError: { code: string; message: string } | null;
beforeEach(() => {
	inserted = [];
	insertError = null;
});

const supabase = {
	from: (table: string) => {
		const filters: Record<string, unknown> = {};
		const builder = {
			insert: (row: Record<string, unknown>) => {
				if (!insertError) inserted.push([table, row]);
				const result = Promise.resolve({
					data: insertError ? null : { id: 'new-row' },
					error: insertError
				});
				return Object.assign(result, { select: () => ({ single: () => result }) });
			},
			select: () => builder,
			eq: (column: string, value: unknown) => {
				filters[column] = value;
				return builder;
			},
			limit: () =>
				Promise.resolve({
					data: inserted.filter(
						([name, row]) =>
							name === table && row.listing_id === filters.listing_id && row.body === filters.body
					),
					error: null
				})
		};
		return builder;
	}
} as unknown as SupabaseClient<Database>;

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

/** The member's tap, as the page's Chat records it. */
function tap(message: UIMessage, approved: boolean): UIMessage {
	return {
		...message,
		parts: message.parts.map((part) =>
			'approval' in part && part.state === 'approval-requested'
				? {
						...part,
						state: 'approval-responded',
						approval: { ...part.approval, approved }
					}
				: part
		)
	};
}

describe('a suggested change', () => {
	const propose = () => mockModel(calls('set_status', { id: LISTING, status: 'saved' }));

	it('waits for the member, with the listing as it is today', async () => {
		const answer = await send([question], propose());
		expect(inserted).toEqual([]);
		expect(actionCards(answer.parts)).toMatchObject([
			{
				state: 'waiting',
				listingId: LISTING,
				preview: { address: 'Hamngatan 1', status: 'new' },
				change: { name: 'set_status', status: 'saved' }
			}
		]);
	});

	it('is saved once approved, and the model hears so', async () => {
		const answer = tap(await send([question], propose()), true);
		const model = mockModel(says('Sparad.'));
		const done = await send([question, answer], model);
		expect(inserted).toEqual([
			['listing_status', { listing_id: LISTING, status: 'saved', viewing_at: null }]
		]);
		expect(actionCards(done.parts)).toMatchObject([{ state: 'done', preview: { status: 'new' } }]);
		expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain('"saved":true');
	});

	it('changes nothing when the member says no', async () => {
		const answer = tap(await send([question], propose()), false);
		const done = await send([question, answer], mockModel(says('Inget ändrat.')));
		expect(inserted).toEqual([]);
		expect(actionCards(done.parts)).toMatchObject([{ state: 'declined' }]);
	});

	it('is not saved again when the same approval is sent twice', async () => {
		const answer = tap(await send([question], propose()), true);
		await send([question, answer], mockModel(says('Sparad.')), chatData({ status: 'saved' }));
		expect(inserted).toEqual([]);
	});

	it('says so when it could not be saved', async () => {
		const answer = tap(await send([question], propose()), true);
		insertError = { code: '42501', message: 'denied' };
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const done = await send([question, answer], mockModel(says('Det gick inte.')));
		logged.mockRestore();
		expect(actionCards(done.parts)).toMatchObject([{ state: 'failed' }]);
	});

	it('goes on from a saved change when only the answer after it failed', async () => {
		const answer = tap(await send([question], propose()), true);
		const done = await send([question, answer], mockModel(says('Spa')));
		await send([question, done], mockModel(says('Sparad.')));
		expect(inserted).toHaveLength(1);
	});
});

it('saves a viewing in the household time zone', async () => {
	const viewing = { id: LISTING, date: '2026-12-24', time: '17:00' };
	const answer = tap(await send([question], mockModel(calls('set_viewing', viewing))), true);
	await send([question, answer], mockModel(says('Klart.')));
	expect(inserted).toEqual([
		[
			'listing_status',
			{
				listing_id: LISTING,
				status: 'viewing_booked',
				viewing_at: '2026-12-24T16:00:00.000Z'
			}
		]
	]);
});

it('saves a note once, also when the approval is sent twice', async () => {
	const note = { id: LISTING, text: ' Ingen parkering. ' };
	const answer = tap(await send([question], mockModel(calls('add_note', note))), true);
	await send([question, answer], mockModel(says('Klart.')));
	await send([question, answer], mockModel(says('Klart.')));
	expect(inserted).toEqual([['listing_note', { listing_id: LISTING, body: 'Ingen parkering.' }]]);
});

describe('a change to what the listing already has', () => {
	const viewingAt = '2026-12-24T16:00:00+00:00';
	it.each([
		['set_status', { id: LISTING, status: 'saved' }, { status: 'saved' }],
		[
			'set_viewing',
			{ id: LISTING, date: '2026-12-24', time: '17:00' },
			{ status: 'viewing_booked', viewing_at: viewingAt }
		]
	] as const)('is not suggested: %s', async (name, input, today) => {
		const answer = await send(
			[question],
			mockModel(calls(name, input), says('Den är redan det.')),
			chatData(today)
		);
		expect(actionCards(answer.parts)).toEqual([]);
	});

	it('still counts as saved when an approval is sent again', async () => {
		const answer = tap(
			await send([question], mockModel(calls('set_status', { id: LISTING, status: 'saved' }))),
			true
		);
		const done = await send(
			[question, answer],
			mockModel(says('Sparad.')),
			chatData({ status: 'saved' })
		);
		expect(actionCards(done.parts)).toMatchObject([{ state: 'done' }]);
		expect(inserted).toEqual([]);
	});
});

describe('a change that cannot be right', () => {
	const other = '00000000-0000-4000-8000-000000000999';
	it.each([
		['set_status', { id: other, status: 'saved' }],
		['set_viewing', { id: LISTING, date: '2027-02-30', time: '17:00' }],
		['add_note', { id: LISTING, text: '  ' }]
	])('never reaches the member: %s', async (name, input) => {
		const answer = await send([question], mockModel(calls(name, input), says('Vilken?')));
		expect(actionCards(answer.parts)).toEqual([]);
		expect(inserted).toEqual([]);
	});

	it('is turned down again when a browser approves it anyway', async () => {
		const answer = tap(
			await send([question], mockModel(calls('set_status', { id: LISTING, status: 'saved' }))),
			true
		);
		const forged = JSON.parse(JSON.stringify(answer).replaceAll(LISTING, other)) as UIMessage;
		await send([question, forged], mockModel(says('Nej.')));
		expect(inserted).toEqual([]);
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
