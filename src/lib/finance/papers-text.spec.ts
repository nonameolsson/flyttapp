import { describe, expect, it } from 'vitest';
import { papersText } from './papers-text.ts';
import type { PaperToFix } from './readiness.ts';

const papers: PaperToFix[] = [
	{ userId: 'a', item: 'employment_certificate', state: 'stale' },
	{ userId: 'b', item: 'employment_certificate', state: 'missing' },
	{ userId: 'b', item: 'references', state: 'missing' }
];

describe('papersText', () => {
	it('says each paper once, with whose it is', () => {
		expect(papersText(papers, { a: 'Alex', b: 'Sam' }, 'sv')).toBe(
			'anställningsintyg (Alex och Sam), boendereferens (Sam)'
		);
	});

	it('names nobody in a household of one', () => {
		expect(papersText(papers.slice(0, 1), { a: 'Alex' }, 'sv')).toBe('anställningsintyg');
	});
});
