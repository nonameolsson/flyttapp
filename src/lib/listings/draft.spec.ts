import { describe, expect, it } from 'vitest';
import { buildSummary } from '#lib/finance/summary.ts';
import { MESSAGE_MAX } from '#lib/messages.ts';
import {
	draftInstructions,
	draftPrompt,
	householdFacts,
	normalizeDraft,
	parseDraftForm
} from './draft.ts';

function form(entries: [string, string][]): FormData {
	const data = new FormData();
	for (const [name, value] of entries) data.append(name, value);
	return data;
}

describe('parseDraftForm', () => {
	it('keeps only known fields and adds the savings choice', () => {
		const parsed = parseDraftForm(
			form([
				['body', 'Hej!'],
				['language', 'en'],
				['f', 'names'],
				['f', 'income'],
				['f', 'bank_account'],
				['savings', 'range']
			])
		);
		expect(parsed).toEqual({
			ok: true,
			value: { message: 'Hej!', language: 'en', fields: ['names', 'income', 'savings_range'] }
		});
	});

	it('sends no finance fields when none are ticked', () => {
		const parsed = parseDraftForm(form([['body', 'Hej!']]));
		expect(parsed).toEqual({ ok: true, value: { message: 'Hej!', language: 'sv', fields: [] } });
	});

	it('never asks for the contact details, even when a form names them', () => {
		const parsed = parseDraftForm(
			form([
				['body', 'Hej!'],
				['f', 'contact'],
				['f', 'move_in']
			])
		);
		expect(parsed.ok && parsed.value.fields).toEqual(['move_in']);
	});

	it('refuses an empty or too long message, or one with a personal identity number', () => {
		expect(parseDraftForm(form([['body', '  ']]))).toEqual({ ok: false, problem: 'empty' });
		expect(parseDraftForm(form([['body', 'x'.repeat(MESSAGE_MAX + 1)]]))).toEqual({
			ok: false,
			problem: 'too_long'
		});
		expect(parseDraftForm(form([['body', 'Mitt nummer är 19900101-1234']]))).toEqual({
			ok: false,
			problem: 'personnummer'
		});
	});
});

describe('householdFacts', () => {
	it('lists only what the summary holds', () => {
		const doc = buildSummary(
			{
				fields: ['names', 'income'],
				combined_income: 52000,
				members: [{ name: 'Alex', monthly_income: 30000 }, { name: 'Sam' }]
			},
			{ locale: 'en' }
		);
		const facts = householdFacts(doc);
		expect(facts.some((line) => line.includes('52,000'))).toBe(true);
		expect(facts).toContain('Alex:');
		expect(facts.join('\n')).not.toMatch(/savings/i);
	});
});

describe('draftPrompt', () => {
	it('holds the message, the listing and the facts', () => {
		const prompt = draftPrompt({
			message: 'Hej!\n\nVänliga hälsningar\nAlex',
			listing: {
				title: 'Tvåa "nära" hamnen',
				address: 'Storgatan 1',
				area: 'Simrishamn',
				type: 'apartment',
				rooms: 2,
				size_m2: 54,
				rent_sek: 8500,
				available_from: null,
				description: 'Husdjur välkomna.'
			},
			facts: []
		});
		expect(prompt).toContain('<message>\nHej!');
		expect(prompt).toContain(`title="Tvåa 'nära' hamnen"`);
		expect(prompt).toContain('Rent (SEK/month): 8500');
		expect(prompt).not.toContain('Available from');
		expect(prompt).toContain('(none shared)');
	});

	it('asks for the message language', () => {
		expect(draftInstructions('sv')).toContain('in Swedish');
		expect(draftInstructions('en')).toContain('in English');
	});
});

describe('normalizeDraft', () => {
	const link = 'https://example.org/s/abc123';

	it('tidies the text and keeps it when the link is there', () => {
		expect(normalizeDraft({ message: `Hej!\r\n\n\n\nLänk: ${link}  \n` }, `Se ${link}`)).toBe(
			`Hej!\n\nLänk: ${link}`
		);
	});

	it('adds a link the model dropped', () => {
		expect(normalizeDraft({ message: 'Hej!' }, `Sammanfattning: ${link}`)).toBe(`Hej!\n\n${link}`);
	});

	it('refuses an empty or too long answer, or one with a personal identity number', () => {
		expect(normalizeDraft({ message: '  ' }, 'Hej')).toBeNull();
		expect(normalizeDraft({ message: 'x'.repeat(MESSAGE_MAX + 1) }, 'Hej')).toBeNull();
		expect(normalizeDraft({ message: 'Hej, 900101-1234' }, 'Hej')).toBeNull();
	});
});
