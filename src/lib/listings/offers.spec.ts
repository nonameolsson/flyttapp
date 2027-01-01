import { describe, expect, it } from 'vitest';
import { rowOffers } from './offers.ts';

const home: Parameters<typeof rowOffers>[0] = {
	status: 'new',
	removed: false,
	hasPlan: true,
	hasFurniture: false,
	hasPosition: true,
	travelOn: true,
	hasOwnPlace: false,
	moveInOn: null,
	today: '2027-03-01'
};

describe('rowOffers', () => {
	it('offers what the household has not added', () => {
		expect(rowOffers(home)).toEqual({ furniture: true, travel: true });
		expect(rowOffers({ ...home, hasFurniture: true, hasOwnPlace: true })).toEqual({
			furniture: false,
			travel: false
		});
	});

	it('offers nothing the page could not show afterwards', () => {
		expect(rowOffers({ ...home, hasPlan: false }).furniture).toBe(false);
		expect(rowOffers({ ...home, hasPosition: false }).travel).toBe(false);
		expect(rowOffers({ ...home, travelOn: false }).travel).toBe(false);
	});

	it('is quiet about a home that is over', () => {
		const none = { furniture: false, travel: false };
		expect(rowOffers({ ...home, status: 'rejected' })).toEqual(none);
		expect(rowOffers({ ...home, status: 'declined' })).toEqual(none);
		expect(rowOffers({ ...home, status: 'saved', removed: true })).toEqual(none);
	});

	it('offers the furniture for a signed home until the evening before the move', () => {
		const signed = { ...home, status: 'signed' as const, removed: true };
		expect(rowOffers(signed)).toEqual({ furniture: true, travel: false });
		expect(rowOffers({ ...signed, moveInOn: '2027-03-03' }).furniture).toBe(true);
		expect(rowOffers({ ...signed, moveInOn: '2027-03-02' }).furniture).toBe(false);
		expect(rowOffers({ ...signed, moveInOn: '2027-03-01' }).furniture).toBe(false);
	});
});
