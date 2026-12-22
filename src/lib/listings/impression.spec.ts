import { describe, expect, it } from 'vitest';
import {
	addSpoken,
	cleanImpression,
	dropKeptImpressions,
	keptImpressionKey,
	MAX_IMPRESSION_CHARS,
	normalizeImpression,
	parseKeptImpression
} from './impression.ts';

const text =
	'ja alltså köket var jättefint och nytt men det hördes mycket från vägen\noch förråd finns i källaren';

describe('cleanImpression', () => {
	it('takes out personal identity numbers', () => {
		expect(cleanImpression(' Fint. Jag är 850101-1234 ')).toEqual({
			ok: true,
			text: 'Fint. Jag är […]'
		});
	});

	it('refuses an empty and a too long text', () => {
		expect(cleanImpression(' \n ')).toEqual({ ok: false, reason: 'empty' });
		expect(cleanImpression('a'.repeat(MAX_IMPRESSION_CHARS + 1))).toEqual({
			ok: false,
			reason: 'too_long'
		});
	});
});

describe('normalizeImpression', () => {
	const rating = (aspect: 'kitchen_bath' | 'noise', value: number, quote: string) => ({
		aspect,
		value,
		quote
	});

	it('keeps values whose quote is in the text, whatever the punctuation', () => {
		const read = normalizeImpression(
			{
				note: ' Köket är nytt.\n\nDet hörs från vägen. ',
				ratings: [
					rating('kitchen_bath', 5, 'Köket var jättefint, och nytt'),
					rating('noise', 2, 'mycket från vägen och förråd')
				]
			},
			text
		);
		expect(read).toEqual({
			note: 'Köket är nytt.\nDet hörs från vägen.',
			ratings: [
				{ field: 'kitchen_bath', value: 5, quote: 'Köket var jättefint, och nytt' },
				{ field: 'noise', value: 2, quote: 'mycket från vägen och förråd' }
			]
		});
	});

	it('drops quotes not in the text, parts of words, empty quotes and a second value', () => {
		const read = normalizeImpression(
			{
				note: 'Fint kök.',
				ratings: [
					rating('noise', 4, 'det var tyst'),
					rating('noise', 4, 'väg'),
					rating('noise', 4, ' … '),
					rating('kitchen_bath', 4, 'köket var jättefint'),
					rating('kitchen_bath', 1, 'köket')
				]
			},
			text
		);
		expect(read?.ratings).toEqual([
			{ field: 'kitchen_bath', value: 4, quote: 'köket var jättefint' }
		]);
	});

	it('drops values outside 1 to 5', () => {
		const values = [0, 6, 3.5].map((value) => rating('noise', value, 'mycket från vägen'));
		expect(normalizeImpression({ note: 'x', ratings: values }, text)?.ratings).toEqual([]);
	});

	it('is null when there is nothing to show', () => {
		expect(normalizeImpression({ note: ' ', ratings: [] }, text)).toBeNull();
	});
});

describe('addSpoken', () => {
	it('joins what was heard with a space where one is missing', () => {
		expect(addSpoken('', ' hej ')).toBe('hej');
		expect(addSpoken('Fint kök.', 'ljust')).toBe('Fint kök. ljust');
		expect(addSpoken('Fint kök.\n', 'ljust')).toBe('Fint kök.\nljust');
		expect(addSpoken('Fint', '  ')).toBe('Fint');
	});

	it('stops at the longest text', () => {
		expect(addSpoken('a'.repeat(MAX_IMPRESSION_CHARS), 'b')).toHaveLength(MAX_IMPRESSION_CHARS);
	});
});

describe('the text kept on the device', () => {
	const DAY = 24 * 60 * 60 * 1000;
	const now = 100 * DAY;
	const kept = (at: number) => JSON.stringify({ at, text: 'Ljust' });

	it('is read back for a week', () => {
		expect(parseKeptImpression(kept(now - DAY), now)).toBe('Ljust');
		expect(parseKeptImpression(kept(now - 8 * DAY), now)).toBeNull();
		expect(parseKeptImpression('{', now)).toBeNull();
		expect(parseKeptImpression(null, now)).toBeNull();
	});

	it('is dropped when old, and all of it at sign-out, without touching other keys', () => {
		const items = new Map([
			[keptImpressionKey('u', 'old'), kept(now - 8 * DAY)],
			[keptImpressionKey('u', 'new'), kept(now)],
			['flyttapp:reply:u:l', 'x']
		]);
		const storage = {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (key: string) => items.get(key) ?? null,
			removeItem: (key: string) => void items.delete(key)
		};
		dropKeptImpressions(storage, 'old', now);
		expect([...items.keys()]).toEqual([keptImpressionKey('u', 'new'), 'flyttapp:reply:u:l']);
		dropKeptImpressions(storage, 'all', now);
		expect([...items.keys()]).toEqual(['flyttapp:reply:u:l']);
	});
});
