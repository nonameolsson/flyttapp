import { describe, expect, it } from 'vitest';
import {
	detectAvailableFrom,
	detectBuildYear,
	detectCondition,
	detectRenovationYear,
	findStreet,
	mentionsBalcony,
	mentionsGarden,
	parsePastedListing
} from './text.ts';

const TODAY = new Date('2026-12-19T12:00:00Z');

describe('detectCondition', () => {
	it('finds good and poor condition', () => {
		expect(detectCondition('Nyrenoverad 3:a med nytt kök')).toBe('good');
		expect(detectCondition('Nyproduktion 2026')).toBe('good');
		expect(detectCondition('Huset har ett visst renoveringsbehov')).toBe('poor');
		expect(detectCondition('Trevlig lägenhet nära havet')).toBeNull();
	});

	it('gives up when the text says both', () => {
		expect(detectCondition('Nytt kök men sliten hall')).toBeNull();
	});
});

describe('features', () => {
	it('finds balconies, patios and gardens', () => {
		expect(mentionsBalcony('Egen balkong mot innergården')).toBe(true);
		expect(mentionsBalcony('Uteplats i söderläge')).toBe(true);
		expect(mentionsBalcony('Två sovrum')).toBeNull();
		expect(mentionsGarden('Stor trädgård')).toBe(true);
		expect(mentionsGarden('Ingen trädgård')).toBeNull();
	});

	it('finds build and renovation years', () => {
		expect(detectBuildYear('Byggnaden uppförd 2003')).toBe(2003);
		expect(detectBuildYear('Byggår: 1965')).toBe(1965);
		expect(detectRenovationYear('Badrummet renoverades 2021')).toBe(2021);
		expect(detectBuildYear('Ring 0701234567')).toBeNull();
	});

	it('finds the move-in date', () => {
		expect(detectAvailableFrom('Ledig från 1 mars', TODAY)).toBe('2027-03-01');
		expect(detectAvailableFrom('Tillträde 2027-02-15', TODAY)).toBe('2027-02-15');
		expect(detectAvailableFrom('inflyttning från 20/12', TODAY)).toBe('2026-12-20');
		expect(detectAvailableFrom('Hej!', TODAY)).toBeNull();
	});
});

describe('parsePastedListing', () => {
	it('reads a made-up Facebook post', () => {
		const post = `Uthyres: ljus 3:a på Exempelgatan i Simrishamn, 78 kvm.
Hyra 9 200 kr/mån inkl värme. Balkong i västerläge. Ledig från 1 februari.
https://www.facebook.com/groups/exempel/posts/123`;
		expect(parsePastedListing(post, TODAY)).toMatchObject({
			url: 'https://www.facebook.com/groups/exempel/posts/123',
			rent_sek: 9200,
			rooms: 3,
			size_m2: 78,
			balcony: true,
			garden: null,
			available_from: '2027-02-01',
			type: null
		});
	});

	it('reads other ways of writing rent, rooms and size', () => {
		const result = parsePastedListing('Villa 4 rok, 120 m2, 10500:- per månad. Möblerad.', TODAY);
		expect(result).toMatchObject({
			rent_sek: 10500,
			rooms: 4,
			size_m2: 120,
			type: 'house',
			furnished: true
		});
	});

	it('handles half rooms and leaves unknown things empty', () => {
		const result = parsePastedListing('Lägenhet 2,5 rum', TODAY);
		expect(result).toMatchObject({ rooms: 2.5, rent_sek: null, size_m2: null, url: null });
		expect(parsePastedListing('Omöblerad lägenhet', TODAY).furnished).toBeNull();
	});
});

describe('findStreet', () => {
	it('finds a street with or without a number', () => {
		expect(findStreet('Tvåa på Exempelgatan 9, 52 kvm')).toBe('Exempelgatan 9');
		expect(findStreet('Ligger på Påhittevägen nära havet')).toBe('Påhittevägen');
	});

	it('is null when no street is named', () => {
		expect(findStreet('Fin trea i Borrby, 3 rok')).toBeNull();
	});
});
