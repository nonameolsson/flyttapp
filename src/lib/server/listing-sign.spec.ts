import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import { SIGN_PHOTO_MAX_BYTES } from '#lib/listings/sign.ts';
import { readSignPhoto } from './listing-sign.ts';

const now = new Date('2026-12-22T12:00:00Z');
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const facts = {
	address: 'Påhittade gatan 3',
	area: 'Exempelby',
	type: 'apartment',
	contract_type: null,
	rent_sek: 6500,
	utilities_included: null,
	utilities_sek: null,
	rooms: 2,
	size_m2: 55,
	balcony: null,
	garden: null,
	furnished: null,
	build_year: null,
	renovation_year: null,
	available_from: '2027-02-01',
	available_to: null,
	closes_at: null
};
const text =
	'LEDIG LÄGENHET\n2 rok, 55 kvm, 6500 kr/mån\nPåhittade gatan 3\nRing 070-000 00 00 eller vard@example.com';

function mockModel(reply: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify(reply) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 1500, noCache: 1500, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 200, text: 200, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

afterEach(() => vi.restoreAllMocks());

describe('readSignPhoto', () => {
	it('fills in the form from the note, with its contact details in the description', async () => {
		const { model, prompts } = mockModel({ found: 'one', text, ...facts });
		const read = await readSignPhoto({ photo, areas: ['Hemlig ort'], now, model });
		expect(read).toMatchObject({
			ok: true,
			text,
			values: {
				title: 'LEDIG LÄGENHET',
				address: 'Påhittade gatan 3',
				rent_sek: '6500',
				rooms: '2',
				size_m2: '55',
				available_from: '2027-02-01',
				contract_type: 'unknown'
			}
		});
		expect(read.ok && read.values.description).toContain('070-000 00 00');
		expect(read.ok && read.values.description).toContain('vard@example.com');
		expect(prompts[0]).toContain('image/jpeg');
		expect(prompts[0]).not.toContain('Hemlig ort');
	});

	it('drops a street and a town that are not in the text it read', async () => {
		const { model } = mockModel({
			found: 'one',
			text: 'Tvåa uthyres, 6500 kr',
			...facts
		});
		const read = await readSignPhoto({ photo, areas: [], now, model });
		expect(read).toMatchObject({ ok: true, values: { address: '', area: '', rent_sek: '6500' } });
	});

	it('takes identity numbers out of the text and the form', async () => {
		const { model } = mockModel({ found: 'one', text: `${text}\n19811218-9876`, ...facts });
		const read = await readSignPhoto({ photo, areas: [], now, model });
		expect(read.ok).toBe(true);
		expect(JSON.stringify(read)).not.toContain('9876');
	});

	it('says why a photo gave nothing', async () => {
		for (const found of ['none', 'several', 'unreadable'] as const) {
			const { model } = mockModel({ found, text: '', ...facts });
			expect(await readSignPhoto({ photo, areas: [], now, model })).toEqual({
				ok: false,
				problem: found
			});
		}
		const { model } = mockModel({ found: 'one', text: '  ', ...facts });
		expect(await readSignPhoto({ photo, areas: [], now, model })).toEqual({
			ok: false,
			problem: 'unreadable'
		});
	});

	it('sends nothing that is not a JPEG or is too large', async () => {
		const { model, prompts } = mockModel({ found: 'one', text, ...facts });
		const large = new Uint8Array(SIGN_PHOTO_MAX_BYTES + 1);
		large.set(photo);
		for (const bad of [new Uint8Array([1, 2, 3]), large]) {
			expect(await readSignPhoto({ photo: bad, areas: [], now, model })).toEqual({
				ok: false,
				problem: 'invalid'
			});
		}
		expect(prompts).toHaveLength(0);
	});

	it('says so when the call fails or AI is not set up', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { model } = mockModel({ found: 'maybe' });
		const failed = { ok: false, problem: 'failed' };
		expect(await readSignPhoto({ photo, areas: [], now, model })).toEqual(failed);
		expect(await readSignPhoto({ photo, areas: [], now })).toEqual(failed);
	});
});
