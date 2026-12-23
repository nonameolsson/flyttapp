import { describe, expect, it } from 'vitest';
import { SIMRISHAMN } from '#lib/testing/areas.ts';
import type { PendingDigestRecipient, UserPreferences } from '#lib/supabase/database.types.ts';
import { chooseDigest, digestNotice, DIGEST_BEST } from './digest.ts';

const NOW = new Date('2027-01-13T07:07:00Z');
const areas = [{ center: SIMRISHAMN.center }];

const preferences = {
	weight_price: 5,
	weight_size: 5,
	weight_freshness: 5,
	weight_condition: 5,
	weight_outdoor: 5,
	weight_distance: 5,
	weight_move_in: 5,
	weight_commute: 0,
	rent_min: 8000,
	rent_max: 10000,
	over_budget_pct: 10,
	include_utilities: true,
	radius_km: 15,
	rooms_min: 2,
	rooms_max: 4,
	target_move_in: null,
	second_hand: 'yes',
	second_hand_min_months: 12,
	alert_threshold: 70
} as UserPreferences;

type Listing = PendingDigestRecipient['listings'][number];

/** A made-up listing in Simrishamn; `rent` decides how well it scores. */
function listing(id: string, rent: number): Listing {
	return {
		id,
		title: null,
		description: null,
		address: `Exempelgatan ${id}`,
		area: 'Simrishamn',
		lat: SIMRISHAMN.center.lat,
		lng: SIMRISHAMN.center.lng,
		rooms: 3,
		rent_sek: rent,
		utilities_sek: null,
		balcony: null,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		contract_type: 'unknown',
		first_seen_at: NOW.toISOString(),
		sources: []
	};
}

const UUIDS = Array.from({ length: 6 }, (_, i) => `00000000-0000-4000-8000-00000000000${i + 1}`);

describe('chooseDigest', () => {
	it('neither counts nor marks a second-hand home the member ruled out', () => {
		const listings = [
			listing(UUIDS[0], 9000),
			{ ...listing(UUIDS[1], 8000), contract_type: 'second_hand' as const }
		];
		const ruledOut = { ...preferences, second_hand: 'no' as const };
		const digest = chooseDigest({ preferences: ruledOut, listings }, areas, NOW);
		expect(digest.count).toBe(1);
		expect(digest.ids).toEqual([UUIDS[0]]);
		expect(chooseDigest({ preferences, listings }, areas, NOW).count).toBe(2);
	});

	it('counts every new listing and names the best few within the hard filters', () => {
		const listings = [
			listing(UUIDS[0], 9500),
			listing(UUIDS[1], 8000),
			// Over budget plus the allowance: counted, never among the best.
			listing(UUIDS[2], 20000),
			listing(UUIDS[3], 8500),
			listing(UUIDS[4], 9000)
		];
		const digest = chooseDigest({ preferences, listings }, areas, NOW);
		expect(digest.count).toBe(5);
		expect(digest.best).toHaveLength(DIGEST_BEST);
		expect(digest.best[0].listing.id).toBe(UUIDS[1]);
		expect(digest.best.map((b) => b.listing.id)).not.toContain(UUIDS[2]);
		// Within the filters first, the filtered-out one last.
		expect(digest.ids.at(-1)).toBe(UUIDS[2]);
		expect(digest.ids).toHaveLength(5);
	});

	it('is empty when nothing is new', () => {
		expect(chooseDigest({ preferences, listings: [] }, areas, NOW)).toEqual({
			count: 0,
			best: [],
			ids: []
		});
	});
});

describe('digestNotice', () => {
	it('sends nothing for an empty digest', () => {
		expect(digestNotice({ count: 0, best: [], ids: [] }, 'sv')).toBeNull();
	});

	it('names the count and the best listings, and opens the feed with them marked', () => {
		const listings = [listing(UUIDS[0], 8000), listing(UUIDS[1], 9000)];
		const digest = chooseDigest({ preferences, listings }, areas, NOW);
		const notice = digestNotice(digest, 'sv')!;
		expect(notice.title).toBe('2 nya bostäder sedan i går');
		expect(notice.body.split('\n')).toHaveLength(2);
		expect(notice.body.replace(/[\u00a0\u202f]/g, ' ').split('\n')[0]).toMatch(
			/^\d+ · Exempelgatan [\w-]+, Simrishamn · 8 000 kr\/mån · 3 rum$/
		);
		expect(notice).toMatchObject({
			url: `/?new=${UUIDS[0]},${UUIDS[1]}`,
			tag: 'digest',
			kind: 'digest',
			listingId: null
		});
		expect(digestNotice(digest, 'en')!.title).toBe('2 new listings since yesterday');
	});

	it('says so when none of the new listings fit the filters', () => {
		const digest = chooseDigest({ preferences, listings: [listing(UUIDS[0], 30000)] }, areas, NOW);
		const notice = digestNotice(digest, 'en')!;
		expect(notice.title).toBe('1 new listing since yesterday');
		expect(notice.body).toBe('None of them fit your filters. Open Flyttapp to see them.');
	});
});
