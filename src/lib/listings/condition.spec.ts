import { describe, expect, it } from 'vitest';
import {
	conditionIn,
	conditionPrompt,
	normalizeCondition,
	type ConditionAnswer
} from './condition.ts';

const listing = {
	title: 'Tvåa',
	description: 'Ljus tvåa.\nHelt  nytt kök, badrummet är från 1985.',
	type: 'apartment' as const,
	build_year: 1962,
	renovation_year: null,
	photos: ['https://example.com/1.jpg', 'https://example.com/2.jpg']
};

const answer: ConditionAnswer = {
	level: 'good',
	reason_sv: ' Nytt kök men\näldre badrum. ',
	reason_en: 'New kitchen but an older bathroom.',
	phrases: ['Helt nytt kök'],
	photos: [2]
};

describe('conditionPrompt', () => {
	it('numbers the photos and gives the known facts and the text', () => {
		const [message] = conditionPrompt(listing);
		const content = message.content as { type: string; text?: string; data?: URL }[];
		expect(content.map((part) => part.text ?? part.data?.href)).toEqual([
			'Photo 1:',
			'https://example.com/1.jpg',
			'Photo 2:',
			'https://example.com/2.jpg',
			expect.stringContaining('Helt  nytt kök')
		]);
		expect(content.at(-1)?.text).toContain('Built: 1962');
		expect(content.at(-1)?.text).not.toContain('Renovated');
	});
});

describe('normalizeCondition', () => {
	it('tidies the reason and keeps quotes across line breaks and case', () => {
		expect(normalizeCondition({ ...answer, phrases: ['helt nytt kök'] }, listing)).toEqual({
			level: 'good',
			reason_sv: 'Nytt kök men äldre badrum.',
			reason_en: 'New kitchen but an older bathroom.',
			phrases: ['helt nytt kök'],
			photos: [2]
		});
	});

	it('drops quotes that are not in the listing and photos that were not sent', () => {
		const result = normalizeCondition(
			{ ...answer, phrases: ['totalrenoverad', 'Helt nytt kök', ' '], photos: [3, 2, 0, 2, 1.5] },
			listing
		);
		expect(result).toMatchObject({ phrases: ['Helt nytt kök'], photos: [2] });
	});

	it('cuts a long reason and refuses an empty one', () => {
		expect(
			normalizeCondition({ ...answer, reason_sv: 'a'.repeat(500) }, listing)?.reason_sv
		).toHaveLength(240);
		expect(normalizeCondition({ ...answer, reason_en: ' ' }, listing)).toBeNull();
	});
});

describe('conditionIn', () => {
	it('gives the reason in the member’s language', () => {
		const row = normalizeCondition(answer, listing)!;
		expect(conditionIn(row, 'sv').reason).toBe('Nytt kök men äldre badrum.');
		expect(conditionIn(row, 'en').reason).toBe('New kitchen but an older bathroom.');
	});
});
