import { describe, expect, it } from 'vitest';
import {
	dropRecapDrafts,
	keepRecapDraft,
	parseRecapDraft,
	recapDraftKey,
	sameRecap,
	type RecapDraft
} from './kept-recap.ts';

const draft: RecapDraft = {
	photos: ['a', 'b'],
	cover: 'a',
	greeting: 'Tack!',
	language: 'sv',
	numbers: true
};

describe('what is changed on a recap and not saved', () => {
	it('is kept for a month', () => {
		const kept = keepRecapDraft(draft, 0);
		expect(parseRecapDraft(kept, 1)).toEqual(draft);
		expect(parseRecapDraft(kept, 31 * 86_400_000)).toBeNull();
		expect(parseRecapDraft('{', 1)).toBeNull();
		expect(parseRecapDraft(null, 1)).toBeNull();
	});

	it('is the same whatever order the photos have', () => {
		expect(sameRecap(draft, { ...draft, photos: ['b', 'a'], greeting: 'Tack! ' })).toBe(true);
		expect(sameRecap(draft, { ...draft, photos: ['a'] })).toBe(false);
		expect(sameRecap(draft, { ...draft, greeting: '' })).toBe(false);
	});

	it('goes at sign-out', () => {
		const kept = new Map([
			[recapDraftKey('me', 'home'), keepRecapDraft(draft, 0)],
			['other', 'stays']
		]);
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => void kept.delete(key)
		};
		dropRecapDrafts(storage, 'old', 1);
		expect(kept.size).toBe(2);
		dropRecapDrafts(storage, 'all', 1);
		expect([...kept.keys()]).toEqual(['other']);
	});
});
