import { describe, expect, it } from 'vitest';
import {
	MAX_RED_FLAGS,
	MAX_SUMMARY_CHARS,
	normalizeSummary,
	summaryIn,
	summaryPrompt
} from './summary.ts';

const listing = {
	title: 'Tvåa vid "hamnen"',
	description: 'Ljus tvåa med utsikt. Deposition 3 månader betalas innan visning.',
	type: 'apartment' as const,
	area: 'Simrishamn',
	rooms: 2,
	size_m2: 54,
	rent_sek: 8500,
	available_from: '2027-02-01',
	available_to: null,
	contract_type: 'unknown' as const,
	furnished: null
};

describe('summaryPrompt', () => {
	it('sends the facts and the listing text, and leaves out unknowns', () => {
		const prompt = summaryPrompt(listing);
		expect(prompt).toContain('Rent (SEK/month): 8500');
		expect(prompt).toContain('Available from: 2027-02-01');
		expect(prompt).not.toContain('Contract');
		expect(prompt).not.toContain('Furnished');
		expect(prompt).toContain(`<listing title="Tvåa vid 'hamnen'">`);
		expect(prompt).toContain('betalas innan visning');
	});

	it('cuts very long text', () => {
		const prompt = summaryPrompt({ ...listing, description: 'a'.repeat(20_000) });
		expect(prompt.length).toBeLessThan(7_000);
	});
});

describe('normalizeSummary', () => {
	it('tidies whitespace, cuts long lines and keeps five flags', () => {
		const flag = { sv: ' Fråga  om\n depositionen ', en: 'Ask about the deposit', quote: '  ' };
		const result = normalizeSummary({
			summary_sv: 'x'.repeat(400),
			summary_en: ' Bright flat ',
			red_flags: Array.from({ length: 7 }, () => flag)
		});
		expect(result?.summary_sv).toHaveLength(MAX_SUMMARY_CHARS);
		expect(result?.summary_sv.endsWith('…')).toBe(true);
		expect(result?.summary_en).toBe('Bright flat');
		expect(result?.red_flags).toHaveLength(MAX_RED_FLAGS);
		expect(result?.red_flags[0]).toEqual({
			sv: 'Fråga om depositionen',
			en: 'Ask about the deposit',
			quote: null
		});
	});

	it('drops empty flags and answers null without a summary', () => {
		expect(
			normalizeSummary({
				summary_sv: 'Tvåa',
				summary_en: 'Flat',
				red_flags: [{ sv: '', en: 'x', quote: null }]
			})?.red_flags
		).toEqual([]);
		expect(normalizeSummary({ summary_sv: ' ', summary_en: 'Flat', red_flags: [] })).toBeNull();
	});
});

describe('summaryIn', () => {
	const row = {
		summary_sv: 'Ljus tvåa',
		summary_en: 'Bright flat',
		red_flags: [
			{ sv: 'Betalning före visning', en: 'Payment before viewing', quote: 'betalas innan visning' }
		]
	};

	it('picks the member’s language', () => {
		expect(summaryIn(row, 'sv')).toEqual({
			text: 'Ljus tvåa',
			flags: [
				{
					text: 'Betalning före visning',
					quote: 'betalas innan visning',
					ask: { sv: 'Betalning före visning', en: 'Payment before viewing' },
					sign: null
				}
			],
			signs: []
		});
		expect(summaryIn(row, 'en').flags[0].text).toBe('Payment before viewing');
	});
});
