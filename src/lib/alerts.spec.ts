import { describe, expect, it } from 'vitest';
import {
	alertPayloads,
	chooseAlerts,
	isQuietTime,
	isValidTimeZone,
	type ChosenAlert
} from './alerts.ts';
import { SIMRISHAMN } from './testing/areas.ts';
import type { PendingAlertRecipient, UserPreferences } from './supabase/database.types.ts';

const NOW = new Date('2026-12-19T12:00:00Z');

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
	alert_threshold: 70,
	quiet_hours_start: '22:00:00',
	quiet_hours_end: '07:00:00',
	time_zone: 'Europe/Stockholm'
} as UserPreferences;

type PendingListing = PendingAlertRecipient['listings'][number];

/** A made-up listing in central Simrishamn that scores well with the defaults. */
function listing(overrides: Partial<PendingListing> = {}): PendingListing {
	return {
		id: 'l1',
		title: null,
		description: 'Nyrenoverad lägenhet.',
		address: 'Testgatan 1',
		area: 'Simrishamn',
		lat: SIMRISHAMN.center.lat,
		lng: SIMRISHAMN.center.lng,
		rooms: 3,
		rent_sek: 8000,
		utilities_sek: null,
		balcony: true,
		garden: null,
		build_year: null,
		renovation_year: null,
		available_from: null,
		available_to: null,
		contract_type: 'unknown',
		first_seen_at: NOW.toISOString(),
		sources: [],
		...overrides
	};
}

describe('isQuietTime', () => {
	// 2026-12-19 is winter time: Stockholm is UTC+1.
	const at = (utc: string) => new Date(`2026-12-19T${utc}:00Z`);

	it("handles quiet hours across midnight in the member's time zone", () => {
		expect(isQuietTime(at('20:59'), '22:00', '07:00', 'Europe/Stockholm')).toBe(false);
		expect(isQuietTime(at('21:00'), '22:00', '07:00', 'Europe/Stockholm')).toBe(true);
		expect(isQuietTime(at('03:00'), '22:00', '07:00', 'Europe/Stockholm')).toBe(true);
		expect(isQuietTime(at('05:59'), '22:00', '07:00', 'Europe/Stockholm')).toBe(true);
		expect(isQuietTime(at('06:00'), '22:00', '07:00', 'Europe/Stockholm')).toBe(false);
	});

	it('handles quiet hours within one day', () => {
		expect(isQuietTime(at('12:30'), '13:00:00', '14:00:00', 'Europe/Stockholm')).toBe(true);
		expect(isQuietTime(at('13:00'), '13:00:00', '14:00:00', 'Europe/Stockholm')).toBe(false);
	});

	it('treats equal start and end as no quiet hours', () => {
		expect(isQuietTime(at('03:00'), '00:00', '00:00', 'Europe/Stockholm')).toBe(false);
	});

	it('falls back to Swedish time for an unknown time zone', () => {
		expect(isValidTimeZone('Mars/Olympus')).toBe(false);
		expect(isQuietTime(at('21:30'), '22:00', '07:00', 'Mars/Olympus')).toBe(true);
	});
});

describe('chooseAlerts', () => {
	it('never alerts about a second-hand home the member ruled out', () => {
		const listings = [listing({ contract_type: 'second_hand' })];
		const threshold = { ...preferences, alert_threshold: 0 };
		const choose = (second_hand: 'yes' | 'no') =>
			chooseAlerts({ preferences: { ...threshold, second_hand }, listings }, [], NOW);
		expect(choose('yes')).toHaveLength(1);
		expect(choose('no')).toHaveLength(0);
	});

	it('alerts listings at or above the threshold, best first', () => {
		const good = listing({ id: 'good' });
		const better = listing({ id: 'better', garden: true });
		const weak = listing({ id: 'weak', rooms: 1, rent_sek: 10400, balcony: false, garden: false });
		const chosen = chooseAlerts({ preferences, listings: [good, weak, better] }, [SIMRISHAMN], NOW);
		expect(chosen.map((alert) => alert.listing.id)).toEqual(['better', 'good']);
		expect(chosen[0].score).toBeGreaterThanOrEqual(70);
	});

	it("uses the member's own threshold", () => {
		const chosen = chooseAlerts(
			{ preferences: { ...preferences, alert_threshold: 100 }, listings: [listing()] },
			[SIMRISHAMN],
			NOW
		);
		expect(chosen).toEqual([]);
	});

	it('never alerts listings outside a hard filter', () => {
		const tooExpensive = listing({ rent_sek: 20000 });
		const farAway = listing({ lat: 55.9, lng: 13.2 });
		const chosen = chooseAlerts(
			{ preferences: { ...preferences, alert_threshold: 0 }, listings: [tooExpensive, farAway] },
			[SIMRISHAMN],
			NOW
		);
		expect(chosen).toEqual([]);
	});
});

describe('alertPayloads', () => {
	const alert = (
		id: string,
		score: number,
		overrides: Partial<PendingListing> = {}
	): ChosenAlert => ({
		listing: listing({ id, ...overrides }),
		score
	});

	it("gives score, rent, rooms, area and a link, in the member's language", () => {
		expect(alertPayloads([alert('abc', 82, { rent_sek: 9500, rooms: 2.5 })], 'sv')).toEqual([
			{
				title: 'Ny bostad: 82/100',
				body: 'Testgatan 1, Simrishamn · 9\u00a0500 kr/mån · 2,5 rum',
				url: '/listings/abc',
				tag: 'listing-abc',
				kind: 'alert',
				listingId: 'abc'
			}
		]);
		expect(alertPayloads([alert('abc', 82, { rent_sek: 9500 })], 'en')[0]).toMatchObject({
			title: 'New listing: 82/100',
			body: 'Testgatan 1, Simrishamn · 9,500 kr/month · 3 rooms'
		});
	});

	it('starts with the street, and names the town once', () => {
		const body = (overrides: Partial<PendingListing>) =>
			alertPayloads([alert('x', 75, { rent_sek: null, rooms: 3, ...overrides })], 'sv')[0].body;
		expect(body({ address: 'Testgatan 1' })).toBe('Testgatan 1, Simrishamn · 3 rum');
		expect(body({ address: 'Testgatan 1, SIMRISHAMN' })).toBe('Testgatan 1, SIMRISHAMN · 3 rum');
	});

	it('says first that a home has warning signs or a flag (spec 7.9)', () => {
		const ad = {
			description: 'Betala depositionen innan visning.',
			sources: [{ source: 'facebook' as const, posted_at: null }]
		};
		const body = (overrides: Partial<PendingListing>) =>
			alertPayloads([alert('x', 75, { rent_sek: null, rooms: null, ...overrides })], 'sv')[0].body;
		expect(body(ad)).toBe('Varningstecken: betalning före visning. Testgatan 1, Simrishamn');
		const key = 'pay_before_viewing:betala depositionen innan visning';
		expect(body({ ...ad, scam_flags: [{ sign: key }] })).toBe('Testgatan 1, Simrishamn');
		expect(body({ scam_flags: [{ sign: null }] })).toBe(
			'Varningstecken: flaggad av er. Testgatan 1, Simrishamn'
		);
		expect(body({ ...ad, sources: [{ source: 'boio', posted_at: null }] })).toBe(
			'Testgatan 1, Simrishamn'
		);
	});

	it('counts the warned homes in a summary', () => {
		const alerts = ['a', 'b', 'c', 'd'].map((id) =>
			alert(id, 80, { scam_flags: id === 'a' ? [{ sign: null }] : [] })
		);
		expect(alertPayloads(alerts, 'sv')[0].body).toBe(
			'1 med varningstecken. Bäst: 80/100. Öppna Flyttapp för att se dem.'
		);
	});

	it('leaves out what the listing does not state', () => {
		const [payload] = alertPayloads(
			[alert('x', 75, { rent_sek: null, rooms: null, area: null, address: 'Testgatan 1' })],
			'sv'
		);
		expect(payload.body).toBe('Testgatan 1');
	});

	it('sends one summary when many alerts arrive at once', () => {
		const alerts = [alert('a', 71), alert('b', 90), alert('c', 75), alert('d', 80)];
		expect(alertPayloads(alerts, 'sv')).toEqual([
			{
				title: '4 nya bostäder över din gräns',
				body: 'Bäst: 90/100. Öppna Flyttapp för att se dem.',
				url: '/?new=a,b,c,d',
				tag: 'new-listings',
				kind: 'alert_summary',
				listingId: null
			}
		]);
		expect(alertPayloads(alerts.slice(0, 3), 'sv')).toHaveLength(3);
	});
});
