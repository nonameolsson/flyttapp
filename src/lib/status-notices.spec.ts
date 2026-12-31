import { describe, expect, it } from 'vitest';
import type { ListingStatusName } from '#lib/supabase/database.types.ts';
import {
	statusNotices,
	statusPushes,
	takenBack,
	wantsToKnow,
	type StatusNoticeChange
} from './status-notices.ts';

const preferences = {
	quiet_hours_start: '22:00:00',
	quiet_hours_end: '07:00:00',
	time_zone: 'Europe/Stockholm',
	notify_status_changes: 'all' as const
};
const NOW = new Date('2027-01-05T10:00:00Z');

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
		answer_by: null,
		before: { status: 'new', viewing_at: null, answer_by: null },
		...overrides
	};
}

const noticeOf = (c: StatusNoticeChange, language: 'sv' | 'en' = 'sv') =>
	statusNotices([c], { language, preferences }, NOW)[0];
const titleOf = (c: StatusNoticeChange, language: 'sv' | 'en' = 'sv') =>
	noticeOf(c, language).title;

/** A viewing booked for two days ahead, as the member last knew it. */
const booked = {
	status: 'viewing_booked' as const,
	viewing_at: '2027-01-07T13:00:00Z',
	answer_by: null
};
const from = (status: ListingStatusName) => ({
	before: { status, viewing_at: null, answer_by: null }
});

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
		expect(titleOf(change('viewing_booked'))).toBe('Sam bokade en visning, tid saknas');
	});

	it('says a viewing was moved when it had another time', () => {
		const before = {
			status: 'viewing_booked' as const,
			viewing_at: '2027-01-06T13:00:00Z',
			answer_by: null
		};
		expect(
			titleOf(
				change('viewing_booked', { viewing_at: '2027-01-07T13:00:00Z', answer_by: null, before })
			)
		).toContain('flyttade visningen till');
	});

	it('says that a viewing ahead was removed, whatever step it went back to', () => {
		for (const status of ['saved', 'applied', 'new'] as const)
			expect(titleOf(change(status, { before: booked }))).toMatch(
				/^Sam tog bort visningen tors 7 jan\.? 14:00$/
			);
		expect(noticeOf(change('saved', { before: booked })).body).toMatch(/\. Nu: Sparad$/);
		expect(titleOf(change('saved', { before: booked }), 'en')).toMatch(
			/^Sam removed the viewing Thu,? 7 Jan 14:00$/
		);
		expect(titleOf(change('viewing_booked', { before: booked }))).toMatch(
			/^Sam tog bort tiden för visningen tors 7 jan\.? 14:00$/
		);
	});

	it('mentions a viewing ahead that a decision took away', () => {
		const notice = noticeOf(change('rejected', { before: booked }));
		expect(notice.title).toBe('Ni fick nej på en bostad');
		expect(notice.body).toMatch(
			/Sam ändrade statusen\. Visningen tors 7 jan\.? 14:00 är borttagen\.$/
		);
	});

	it('does not call a viewing that has been held removed', () => {
		const before = { ...booked, viewing_at: '2027-01-04T13:00:00Z', answer_by: null };
		expect(titleOf(change('applied', { before }))).toBe('Sam har sökt en bostad');
		expect(titleOf(change('saved', { before }))).toBe('Sam ändrade tillbaka till Sparad');
		expect(noticeOf(change('rejected', { before })).body).not.toContain('borttagen');
	});

	it('says what each status means', () => {
		expect(titleOf(change('applied', from('saved')))).toBe('Sam har sökt en bostad');
		expect(titleOf(change('applied'), 'en')).toBe('Sam applied for a home');
		expect(titleOf(change('offered', from('applied')))).toBe('Ni har fått ett erbjudande');
		expect(titleOf(change('offered', from('rejected')))).toBe('Ni har fått ett erbjudande');
		expect(titleOf(change('declined', from('offered')))).toBe('Sam har tackat nej till en bostad');
		expect(titleOf(change('signed', from('offered')))).toBe('Kontraktet är skrivet');
		expect(titleOf(change('new', from('saved')))).toBe('Sam tog bort en bostad ur sparade');
	});

	it('does not call a step back a save, an application or an offer', () => {
		expect(titleOf(change('saved', from('applied')))).toBe('Sam ändrade tillbaka till Sparad');
		expect(titleOf(change('applied', from('rejected')))).toBe('Sam ändrade tillbaka till Ansökt');
		expect(titleOf(change('offered', from('signed')))).toBe('Sam ändrade tillbaka till Erbjuden');
		expect(titleOf(change('new', from('rejected')))).toBe('Sam tog bort statusen Nekad');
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
		expect(
			takenBack(change('saved', { before: { status: 'saved', viewing_at: null, answer_by: null } }))
		).toBe(true);
		expect(takenBack(change('saved'))).toBe(false);
	});
});

describe('wantsToKnow', () => {
	it('keeps viewings, answers and contracts, and leaves out what only sorts the list', () => {
		const important = (c: StatusNoticeChange) => wantsToKnow(c, 'important', NOW);
		for (const status of ['viewing_booked', 'offered', 'rejected', 'declined', 'signed'] as const)
			expect(important(change(status))).toBe(true);
		for (const status of ['new', 'saved', 'applied'] as const)
			expect(important(change(status, from('offered')))).toBe(false);
		expect(important(change('saved', { before: booked }))).toBe(true);
	});

	it('follows all and off', () => {
		expect(wantsToKnow(change('saved'), 'all', NOW)).toBe(true);
		expect(wantsToKnow(change('signed'), 'off', NOW)).toBe(false);
	});
});

describe('statusPushes', () => {
	const reader = { language: 'sv' as const, preferences };
	const saves = (n: number) => Array<StatusNoticeChange>(n).fill(change('saved'));

	it('pushes up to three on their own and more as one that opens the list', () => {
		expect(statusPushes(saves(3), reader, NOW)).toHaveLength(3);
		const summary = statusPushes(saves(4), reader, NOW);
		expect(summary).toHaveLength(1);
		expect(summary[0]).toMatchObject({
			title: 'Sam ändrade 4 bostäder',
			body: 'Tryck för att se vilka.',
			url: '/notifications'
		});
	});

	it('names the important ones in the summary, viewings first', () => {
		const viewing = change('viewing_booked', { viewing_at: booked.viewing_at, answer_by: null });
		const [{ body }] = statusPushes([...saves(2), change('rejected'), viewing], reader, NOW);
		expect(body.split('\n')).toEqual([
			expect.stringMatching(/^Sam bokade visning tors 7 jan\.? 14:00$/),
			'Ni fick nej på en bostad',
			'Och 2 till.'
		]);
	});
});

describe('the day to answer an offer by', () => {
	const offered = (answer_by: string | null) => ({
		before: { status: 'offered' as const, viewing_at: null, answer_by }
	});

	it('is told with a new offer', () => {
		const notice = noticeOf(change('offered', { answer_by: '2027-01-14' }));
		expect(notice.title).toBe('Ni har fått ett erbjudande');
		expect(notice.body).toContain('Svara senast');
		expect(notice.body).toContain('14 jan');
	});

	it('is told when set, moved or taken away', () => {
		const set = change('offered', { answer_by: '2027-01-14', ...offered(null) });
		expect(titleOf(set)).toMatch(/^Sam: svara på erbjudandet senast .*14 jan/);
		expect(takenBack(set)).toBe(false);
		expect(titleOf(change('offered', offered('2027-01-14')))).toBe('Sam tog bort sista svarsdagen');
		expect(
			takenBack(change('offered', { answer_by: '2027-01-14', ...offered('2027-01-14') }))
		).toBe(true);
	});
});
