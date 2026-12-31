import { describe, expect, it } from 'vitest';
import { keptSentenceText, parseKeptSentence, type KeptSentence } from './kept-sentence';
import { EVEN_WEIGHTS, VISITOR_DEFAULTS } from './visitor';

const untouched: KeptSentence = {
	wishes: { town: '', townId: null, ...VISITOR_DEFAULTS, weights: EVEN_WEIGHTS },
	picked: null,
	unsure: null
};
const picked = {
	id: 7,
	name: 'Ystad',
	landlords: [{ id: 'hkm', name: 'HKM' }]
} as unknown as KeptSentence['picked'];
const filled: KeptSentence = {
	wishes: {
		town: 'Ystad',
		townId: 7,
		roomsMin: 4,
		rentMax: 8000,
		weights: { ...EVEN_WEIGHTS, price: 9 }
	},
	picked,
	unsure: null
};

describe('the kept sentence', () => {
	it('comes back as it was left', () => {
		expect(parseKeptSentence(keptSentenceText(filled))).toEqual(filled);
	});

	it('remembers why a typed town was not picked', () => {
		const typed: KeptSentence = {
			wishes: { ...filled.wishes, town: 'Simris', townId: null },
			picked: null,
			unsure: 'failed'
		};
		expect(parseKeptSentence(keptSentenceText(typed))).toEqual(typed);
	});

	it('is not kept when nothing was filled in', () => {
		expect(keptSentenceText(untouched)).toBeNull();
	});

	it('is ignored when it cannot be read, and links no town but its own', () => {
		for (const raw of [null, '', '{', 'null', '{}', '{"wishes":"rent_max=1"}']) {
			expect(parseKeptSentence(raw)).toBeNull();
		}
		const other = JSON.stringify({ ...JSON.parse(keptSentenceText(filled)!), picked: { id: 8 } });
		expect(parseKeptSentence(other)).toMatchObject({ picked: null, wishes: { townId: null } });
	});
});
