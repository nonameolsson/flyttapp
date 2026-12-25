import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
// As in CI: no key, so nothing can reach the real API.
vi.mock('$app/env/private', () => ({ ANTHROPIC_API_KEY: undefined }));

import type { AutofillData } from '#lib/supabase/database.types.ts';
import { answerForm, readForm } from './autofill.ts';

// Made-up people.
const data: AutofillData = {
	language: 'sv',
	household: null,
	members: [
		{
			display_name: 'Ada Hemlig',
			email: 'ada@example.com',
			phone: null,
			first_name: null,
			last_name: null,
			home_address: null,
			home_postal_code: null,
			home_city: null,
			current_landlord: null,
			landlord_contact: null,
			employer: 'Testbolaget',
			employer_contact: null,
			position: null,
			employment_type: null,
			employment_start: null,
			monthly_income: 31234,
			pets: null,
			smoking: null
		}
	]
};

function mockModel(answer: unknown) {
	const prompts: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: (options) => {
			prompts.push(JSON.stringify(options.prompt));
			return Promise.resolve({
				content: [{ type: 'text', text: JSON.stringify(answer) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 300, noCache: 300, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 80, text: 80, reasoning: undefined }
				},
				warnings: []
			});
		}
	});
	return { model, prompts };
}

const form = readForm(
	JSON.stringify({
		questions: [
			{ id: 0, kind: 'text', label: 'Förnamn' },
			{ id: 1, kind: 'text', label: 'Var jobbar du?' },
			{ id: 2, kind: 'text', label: 'Personnummer' }
		]
	})
)!;

describe('answering a form', () => {
	it('asks the model only about unknown questions, without any details', async () => {
		const { model, prompts } = mockModel({ matches: [{ id: 1, detail: 'me.employer' }] });
		const { fills } = await answerForm(form, data, { ai: true, model });
		expect(fills).toEqual([
			{ id: 0, value: 'Ada' },
			{ id: 1, value: 'Testbolaget' }
		]);
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain('Var jobbar du?');
		for (const kept of ['Ada', 'Hemlig', 'example.com', 'Testbolaget', '31234', 'Förnamn']) {
			expect(prompts[0]).not.toContain(kept);
		}
	});

	it('still fills in the usual questions without AI', async () => {
		const { model, prompts } = mockModel({ matches: [] });
		const { fills } = await answerForm(form, data, { ai: false, model });
		expect(fills).toEqual([{ id: 0, value: 'Ada' }]);
		expect(prompts).toHaveLength(0);
	});
});

it('refuses what is not a form', () => {
	expect(readForm('<html>')).toBeNull();
	expect(readForm('null')).toBeNull();
	expect(readForm('{"questions":"x"}')).toBeNull();
});
