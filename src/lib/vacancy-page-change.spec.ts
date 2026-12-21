import { describe, expect, it } from 'vitest';
import {
	changePrompt,
	changeSentence,
	MAX_CHANGE_CHARS,
	MAX_CHANGE_SUMMARY_CHARS,
	normalizeChange,
	pageDiff
} from './vacancy-page-change.ts';

describe('pageDiff', () => {
	it('finds the blocks added and removed', () => {
		const before = 'Lediga lägenheter\nInga lediga just nu.\nKontakt: 0123-45 67 89';
		const after = 'Lediga lägenheter\nTvå rum på Påhittegatan 3.\nKontakt: 0123-45 67 89';
		expect(pageDiff(before, after)).toEqual({
			added: ['Två rum på Påhittegatan 3.'],
			removed: ['Inga lediga just nu.']
		});
	});

	it('sees no change in dates, case or spacing', () => {
		const before = 'Uppdaterad 2027-01-12 08:30\nLEDIGA lägenheter';
		const after = 'Uppdaterad 2027-01-13 14:05\nlediga   lägenheter\n\n';
		expect(pageDiff(before, after)).toEqual({ added: [], removed: [] });
	});
});

describe('changePrompt', () => {
	it('sends the removed and added text, cut when long', () => {
		const prompt = changePrompt({ added: ['x'.repeat(MAX_CHANGE_CHARS + 100)], removed: [] });
		expect(prompt).toContain('<removed>\n(nothing)\n</removed>');
		expect(prompt.length).toBeLessThan(MAX_CHANGE_CHARS + 100);
	});
});

describe('normalizeChange', () => {
	it('tidies and cuts the sentences', () => {
		const long = 'ord '.repeat(200);
		const saved = normalizeChange({ summary_sv: '  En  tvåa. ', summary_en: long });
		expect(saved?.summary_sv).toBe('En tvåa.');
		expect(saved?.summary_en.length).toBe(MAX_CHANGE_SUMMARY_CHARS);
	});

	it('keeps nothing when a sentence is empty', () => {
		expect(normalizeChange({ summary_sv: ' ', summary_en: 'A flat.' })).toBeNull();
	});
});

describe('changeSentence', () => {
	const change = { summary_sv: 'En tvåa.', summary_en: 'A flat.' };
	it('picks the language', () => {
		expect(changeSentence(change, 'sv')).toBe('En tvåa.');
		expect(changeSentence(change, 'en')).toBe('A flat.');
		expect(changeSentence({ summary_sv: null, summary_en: null }, 'sv')).toBeNull();
	});
});
