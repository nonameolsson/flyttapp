import { expect, it } from 'vitest';
import { keepUsed, keptUsed, type UsedProposal } from './used-proposal.ts';

const used: UsedProposal = {
	proposal: { search: { rent_max: 9000 }, weights: {}, unused: [] },
	previous: { search: { rent_max: 11000 }, weights: {}, unused: [] }
};

it('keeps a used proposal for the member who used it, until it is undone', () => {
	expect(keptUsed('a')).toBeNull();
	keepUsed('a', used);
	expect(keptUsed('a')).toEqual(used);
	expect(keptUsed('b')).toBeNull();
	expect(keptUsed(undefined)).toBeNull();
	keepUsed('a', null);
	expect(keptUsed('a')).toBeNull();
});
