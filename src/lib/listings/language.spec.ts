import { describe, expect, it } from 'vitest';
import { textLanguage } from './language.ts';

describe('textLanguage', () => {
	it('tells Swedish from English', () => {
		expect(textLanguage('Ljus lägenhet med kök och balkong på Österlen.')).toBe('sv');
		expect(textLanguage('A bright apartment with a kitchen, close to the sea.')).toBe('en');
	});

	it('goes by what most of the text is written in', () => {
		expect(
			textLanguage('Lägenheten är ljus och har ett nytt kök med plats för sex. For rent!')
		).toBe('sv');
	});

	it('takes the language of the whole listing for a quote that does not tell', () => {
		expect(textLanguage('nyrenoverat 2024')).toBe('sv');
		expect(textLanguage('newly renovated', 'en')).toBe('en');
	});
});
