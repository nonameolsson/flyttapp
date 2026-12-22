import { describe, expect, it } from 'vitest';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import {
	statusNotices,
	statusPushes,
	takenBack,
	type StatusNoticeChange
} from './status-notices.ts';

const preferences = {
	quiet_hours_start: '22:00:00',
	quiet_hours_end: '07:00:00',
	time_zone: 'Europe/Stockholm'
};

/** A made-up change by Sam on a made-up home. */
function change(
	status: ListingStatusName,
	overrides: Partial<StatusNoticeChange> = {}
): StatusNoticeChange {
	return {
		notices: [{ status_id: 'status-1', created_at: '2027-01-05T10:00:00Z' }],
		listing: {
			id: 'listing-1',
			title: null,
			address: 'Testgatan 1',
			area: 'Exempelby',
			rent_sek: 8000,
			rooms: 3
		},
		changed_by_name: 'Sam',
		status,
		viewing_at: null,
		before: { status: 'new', viewing_at: null },
		...overrides
	};
}

const titleOf = (c: StatusNoticeChange, language: 'sv' | 'en' = 'sv') =>
	statusNotices([c], { language, preferences })[0].title;

describe('statusNotices', () => {
	it('says who did what, about which home', () => {
		expect(statusNotices([change('saved')], { language: 'sv', preferences })).toEqual([
			{
				title: 'Sam sparade en bostad',
				body: expect.stringContaining('Exempelby') as string,
				url: '/listings/listing-1',
				tag: 'status-status-1',
				kind: 'status_change',
				listingId: 'listing-1'
			}
		]);
	});

	it('gives a booked viewing its day and time in the member’s time zone', () => {
		const viewing_at = '2027-01-07T13:00:00Z';
		expect(titleOf(change('viewing_booked', { viewing_at }))).toMatch(
			/^Sam bokade visning tors 7 jan\.? 14:00$/
		);
		expect(titleOf(change('viewing_booked', { viewing_at }), 'en')).toMatch(
			/^Sam booked a viewing Thu,? 7 Jan 14:00$/
		);
		expect(titleOf(change('viewing_booked'))).toBe('Sam bokade en visning');
	});

	it('says a viewing was moved when it had another time', () => {
		const before = { status: 'viewing_booked' as const, viewing_at: '2027-01-06T13:00:00Z' };
		expect(
			titleOf(change('viewing_booked', { viewing_at: '2027-01-07T13:00:00Z', before }))
		).toContain('flyttade visningen till');
	});

	it('names other statuses in the member’s language', () => {
		expect(titleOf(change('applied'))).toBe('Sam ändrade status till Ansökt');
		expect(titleOf(change('applied'), 'en')).toBe('Sam changed the status to Applied');
		expect(titleOf(change('new'))).toBe('Sam tog bort en bostad ur sparade');
	});

	it('does without a name', () => {
		expect(titleOf(change('saved', { changed_by_name: ' ' }))).toBe(
			'Den andra i hushållet sparade en bostad'
		);
	});
});

describe('takenBack', () => {
	it('is true when the status is what the member last knew', () => {
		expect(takenBack(change('new'))).toBe(true);
		expect(takenBack(change('saved', { before: { status: 'saved', viewing_at: null } }))).toBe(
			true
		);
		expect(takenBack(change('saved'))).toBe(false);
	});
});

describe('statusPushes', () => {
	it('pushes up to three on their own and more as one that opens the list', () => {
		const notices = (n: number) =>
			statusNotices(Array<StatusNoticeChange>(n).fill(change('saved')), {
				language: 'sv',
				preferences
			});
		expect(statusPushes(notices(3), 'sv')).toHaveLength(3);
		const summary = statusPushes(notices(4), 'sv');
		expect(summary).toHaveLength(1);
		expect(summary[0]).toMatchObject({ title: '4 bostäder har ändrats', url: '/notifications' });
	});
});
