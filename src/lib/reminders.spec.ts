import { describe, expect, it } from 'vitest';
import {
	dueReminders,
	endOfDay,
	reminderPayloads,
	remindersHeld,
	sendTime,
	type ReminderListing
} from './reminders';

const preferences = {
	quiet_hours_start: '22:00:00',
	quiet_hours_end: '07:00:00',
	time_zone: 'Europe/Stockholm',
	reminder_hours_before: [24, 2],
	reminder_saved_days: 3,
	reminder_follow_up_days: 7
};

function listing(overrides: Partial<ReminderListing> = {}): ReminderListing {
	return {
		id: 'listing-1',
		title: 'Ljus trea',
		address: 'Påhittegatan 4',
		area: 'Exempelby',
		rent_sek: 9000,
		rooms: 3,
		closes_at: null,
		removed_at: null,
		status: 'saved',
		status_at: '2027-01-10T09:00:00Z',
		viewing_at: null,
		answer_by: null,
		letter_at: null,
		kept_waiting_at: null,
		sources: ['qasa'],
		sent: [],
		...overrides
	};
}

describe('endOfDay', () => {
	it('is midnight after the day in the time zone', () => {
		// Stockholm is UTC+1 in January.
		expect(endOfDay('2027-01-15', 'Europe/Stockholm')).toBe('2027-01-15T23:00:00.000Z');
		expect(endOfDay('nonsense', 'Europe/Stockholm')).toBeNull();
	});
});

describe('sendTime', () => {
	it('keeps a time outside quiet hours', () => {
		const at = Date.parse('2027-01-15T12:00:00Z');
		expect(sendTime(at, preferences)).toBe(at);
	});

	it('moves a time in quiet hours to an hour before they begin', () => {
		// 22:00 Stockholm is quiet; quiet hours begin at 21:00Z, so 20:00Z or a bit before.
		const moved = sendTime(Date.parse('2027-01-15T21:00:00Z'), preferences);
		expect(moved).toBeLessThanOrEqual(Date.parse('2027-01-15T20:00:00Z'));
		expect(moved).toBeGreaterThan(Date.parse('2027-01-15T19:30:00Z'));
	});
});

describe('dueReminders', () => {
	// Last day 15 January: it ends at 23:00Z (midnight in Stockholm).
	const deadline = listing({ closes_at: '2027-01-15' });

	it('reminds the evening before the last application day', () => {
		// 24 hours before is midnight, in quiet hours: it moves to 21:00 the evening before.
		expect(
			dueReminders({ preferences, listings: [deadline] }, new Date('2027-01-14T19:30:00Z'))
		).toHaveLength(0);
		const due = dueReminders(
			{ preferences, listings: [deadline] },
			new Date('2027-01-14T20:07:00Z')
		);
		expect(due).toEqual([
			{
				listing: deadline,
				kind: 'deadline',
				targetAt: '2027-01-15T23:00:00.000Z',
				claims: [{ kind: 'deadline', target_at: '2027-01-15T23:00:00.000Z', lead_hours: 24 }]
			}
		]);
	});

	it('sends the two-hour reminder before quiet hours begin', () => {
		const sent = [
			{ kind: 'deadline' as const, target_at: '2027-01-15T23:00:00+00:00', lead_hours: 24 }
		];
		const due = dueReminders(
			{ preferences, listings: [{ ...deadline, sent }] },
			new Date('2027-01-15T20:07:00Z')
		);
		expect(due.map((r) => r.claims)).toEqual([
			[{ kind: 'deadline', target_at: '2027-01-15T23:00:00.000Z', lead_hours: 2 }]
		]);
		expect(remindersHeld(preferences, new Date('2027-01-15T20:07:00Z'))).toBe(false);
	});

	it('covers every due reminder with one notification and skips sent ones', () => {
		const due = dueReminders(
			{ preferences, listings: [deadline] },
			new Date('2027-01-15T20:30:00Z')
		);
		expect(due).toHaveLength(1);
		expect(due[0].claims.map((c) => c.lead_hours)).toEqual([24, 2]);

		const sent = due[0].claims;
		expect(
			dueReminders(
				{ preferences, listings: [{ ...deadline, sent }] },
				new Date('2027-01-15T20:40:00Z')
			)
		).toEqual([]);
	});

	it('says nothing once the last day has passed or the listing is applied', () => {
		expect(
			dueReminders({ preferences, listings: [deadline] }, new Date('2027-01-16T08:00:00Z'))
		).toEqual([]);
		expect(
			dueReminders(
				{ preferences, listings: [{ ...deadline, status: 'applied' }] },
				new Date('2027-01-15T12:00:00Z')
			)
		).toEqual([]);
	});

	it('reminds before a booked viewing', () => {
		const viewing = listing({
			status: 'viewing_booked',
			viewing_at: '2027-01-20T13:00:00Z',
			answer_by: null
		});
		expect(
			dueReminders({ preferences, listings: [viewing] }, new Date('2027-01-19T12:00:00Z'))
		).toEqual([]);
		const due = dueReminders(
			{ preferences, listings: [viewing] },
			new Date('2027-01-19T13:07:00Z')
		);
		expect(due.map((r) => [r.kind, r.claims.map((c) => c.lead_hours)])).toEqual([
			['viewing', [24]]
		]);
	});

	it('reminds about a listing only saved for a few days, once', () => {
		const saved = listing();
		expect(
			dueReminders({ preferences, listings: [saved] }, new Date('2027-01-13T08:00:00Z'))
		).toEqual([]);
		const due = dueReminders({ preferences, listings: [saved] }, new Date('2027-01-13T09:07:00Z'));
		expect(due.map((r) => r.claims)).toEqual([
			[{ kind: 'saved', target_at: '2027-01-10T09:00:00Z', lead_hours: 72 }]
		]);
		// Long after, it is not worth sending (for example right after this feature ships).
		expect(
			dueReminders({ preferences, listings: [saved] }, new Date('2027-01-20T09:07:00Z'))
		).toEqual([]);
		// 0 days turns it off.
		expect(
			dueReminders(
				{ preferences: { ...preferences, reminder_saved_days: 0 }, listings: [saved] },
				new Date('2027-01-13T09:07:00Z')
			)
		).toEqual([]);
	});

	it('tells the member when the source removed a saved or applied listing', () => {
		const removed = listing({
			status: 'applied',
			closes_at: '2027-01-15',
			removed_at: '2027-01-12T10:00:00Z'
		});
		const due = dueReminders(
			{ preferences, listings: [removed] },
			new Date('2027-01-12T11:07:00Z')
		);
		expect(due.map((r) => r.kind)).toEqual(['removed']);
	});

	it('sends nothing when every hour is unticked', () => {
		const off = { ...preferences, reminder_hours_before: [] };
		expect(
			dueReminders({ preferences: off, listings: [deadline] }, new Date('2027-01-15T20:30:00Z'))
		).toEqual([]);
	});
});

describe('reminderPayloads', () => {
	const now = new Date('2027-01-15T08:07:00Z');

	it('says when the last day is, in the member language', () => {
		const deadline = listing({ closes_at: '2027-01-15' });
		const [due] = dueReminders({ preferences, listings: [deadline] }, now);
		const [sv] = reminderPayloads([due], { preferences, language: 'sv' }, now);
		expect(sv.title).toBe('Sista ansökningsdag i dag');
		expect(sv.body).toContain('Exempelby');
		expect(sv.url).toBe('/listings/listing-1');
		const [en] = reminderPayloads([due], { preferences, language: 'en' }, now);
		expect(en.title).toBe('Last day to apply is today');
	});

	it('leads to the checklist on the day of the viewing', () => {
		const url = (viewing_at: string) => {
			const viewing = listing({ status: 'viewing_booked', viewing_at });
			const due = dueReminders({ preferences, listings: [viewing] }, now);
			return reminderPayloads(due, { preferences, language: 'sv' }, now)[0].url;
		};
		expect(url('2027-01-15T13:00:00Z')).toBe('/listings/listing-1/viewing');
		expect(url('2027-01-16T07:30:00Z')).toBe('/listings/listing-1');
	});

	it('gives the viewing time in the member time zone', () => {
		const viewing = listing({
			status: 'viewing_booked',
			viewing_at: '2027-01-16T13:00:00Z',
			answer_by: null
		});
		const due = dueReminders(
			{ preferences, listings: [viewing] },
			new Date('2027-01-15T13:07:00Z')
		);
		const [payload] = reminderPayloads(due, { preferences, language: 'sv' }, now);
		expect(payload.title).toBe('Visning i morgon kl. 14:00');
	});

	it('sums up more than three reminders', () => {
		const many = [1, 2, 3, 4].map((n) => ({
			listing: listing({ id: `l${n}` }),
			kind: 'saved' as const,
			targetAt: '2027-01-10T09:00:00Z',
			claims: [{ kind: 'saved' as const, target_at: '2027-01-10T09:00:00Z', lead_hours: 72 }]
		}));
		const payloads = reminderPayloads(many, { preferences, language: 'en' }, now);
		expect(payloads).toHaveLength(1);
		expect(payloads[0].title).toBe('4 reminders');
	});
});

describe('an offer with a last day to answer', () => {
	const offer = listing({ status: 'offered', answer_by: '2027-01-15' });
	// Just past nine in Stockholm, the day before the last day to answer.
	const morning = new Date('2027-01-14T08:07:00Z');
	const due = (l: ReminderListing, now = morning) =>
		dueReminders({ preferences, listings: [l] }, now);

	it('reminds in the morning, the day before and on the day', () => {
		expect(due(offer, new Date('2027-01-14T07:07:00Z'))).toEqual([]);
		expect(due(offer)).toEqual([
			{
				listing: offer,
				kind: 'answer',
				targetAt: '2027-01-15T23:00:00.000Z',
				claims: [{ kind: 'answer', target_at: '2027-01-15T23:00:00.000Z', lead_hours: 24 }]
			}
		]);
		const sent = due(offer)[0].claims;
		expect(due({ ...offer, sent })).toEqual([]);
		expect(due({ ...offer, sent }, new Date('2027-01-14T20:07:00Z'))).toEqual([]);
		expect(due({ ...offer, sent }, new Date('2027-01-15T08:07:00Z'))[0].claims).toMatchObject([
			{ lead_hours: 2 }
		]);
	});

	it('waits until the quiet hours are over', () => {
		const late = { ...preferences, quiet_hours_end: '10:30:00' };
		const at = (now: string) =>
			dueReminders({ preferences: late, listings: [offer] }, new Date(now));
		expect(at('2027-01-14T09:07:00Z')).toEqual([]);
		expect(at('2027-01-14T09:37:00Z')).toHaveLength(1);
	});

	it('reminds of a moved day only, from its own lead times', () => {
		const sent = due(offer)[0].claims;
		const moved = { ...offer, answer_by: '2027-01-20', sent };
		expect(due(moved, new Date('2027-01-15T19:00:00Z'))).toEqual([]);
		expect(due(moved, new Date('2027-01-19T08:07:00Z'))[0].targetAt).toBe(
			'2027-01-20T23:00:00.000Z'
		);
	});

	it('sends nothing without a day, or once signed or declined', () => {
		expect(due({ ...offer, answer_by: null })).toEqual([]);
		expect(due({ ...offer, status: 'signed', answer_by: null })).toEqual([]);
		expect(due({ ...offer, status: 'declined', answer_by: null })).toEqual([]);
	});

	it('still reminds when the source has taken the ad down', () => {
		const gone = { ...offer, removed_at: '2027-01-13T09:00:00Z' };
		expect(due(gone)[0].kind).toBe('answer');
		// Once the day has passed, the removal is what is left to say.
		expect(due(gone, new Date('2027-01-16T09:00:00Z'))[0].kind).toBe('removed');
	});

	it('names the day and opens the home', () => {
		const [notice] = reminderPayloads(due(offer), { preferences, language: 'sv' }, morning);
		expect(notice).toMatchObject({
			title: 'Svara på erbjudandet senast i morgon',
			url: '/listings/listing-1',
			kind: 'answer'
		});
	});
});

describe('following up an application', () => {
	// Applied on 10 January: a week later is the 17th, and nine in Stockholm is 08:00Z.
	const applied = listing({ status: 'applied' });
	const due = (home: ReminderListing, at: string, days = 7) =>
		dueReminders(
			{ preferences: { ...preferences, reminder_follow_up_days: days }, listings: [home] },
			new Date(at)
		);
	const claim = (hours: number, target = applied.status_at) => ({
		kind: 'follow_up' as const,
		target_at: target,
		lead_hours: hours
	});

	it('asks in the morning a week after, and not before', () => {
		expect(due(applied, '2027-01-17T07:30:00Z')).toEqual([]);
		const [reminder] = due(applied, '2027-01-17T08:07:00Z');
		expect(reminder).toMatchObject({ kind: 'follow_up', claims: [claim(168)] });
		const [notice] = reminderPayloads([reminder], { preferences, language: 'sv' });
		expect(notice).toMatchObject({
			title: 'Har hyresvärden svarat?',
			url: '/listings/listing-1',
			kind: 'follow_up'
		});
		expect(notice.body).toContain('Påhittegatan 4');
	});

	it('asks once more after another week, and then stops', () => {
		const once = { ...applied, sent: [claim(168)] };
		expect(due(once, '2027-01-18T08:07:00Z')).toEqual([]);
		expect(due(once, '2027-01-24T08:07:00Z')[0].claims).toEqual([claim(336)]);
		const twice = { ...applied, sent: [claim(168), claim(336)] };
		expect(due(twice, '2027-01-25T08:07:00Z')).toEqual([]);
		// Other days picked afterwards do not start it over.
		expect(due(twice, '2027-01-20T08:07:00Z', 10)).toEqual([]);
	});

	it('says nothing about an application from long ago', () => {
		expect(due(applied, '2027-02-20T08:07:00Z')).toEqual([]);
	});

	it('counts from a later last application day, and from the latest letter', () => {
		const open = { ...applied, closes_at: '2027-01-15' };
		expect(due(open, '2027-01-17T08:07:00Z')).toEqual([]);
		expect(due(open, '2027-01-22T08:07:00Z')).toHaveLength(1);

		const letter_at = '2027-01-18T12:00:00Z';
		const wrote = { ...applied, letter_at, sent: [claim(168)] };
		expect(due(wrote, '2027-01-24T08:07:00Z')).toEqual([]);
		expect(due(wrote, '2027-01-25T08:07:00Z')[0].claims).toEqual([claim(168, letter_at)]);
	});

	it('asks once after they chose to keep waiting', () => {
		const kept_waiting_at = '2027-01-18T12:00:00Z';
		const waits = { ...applied, kept_waiting_at, sent: [claim(168)] };
		expect(due(waits, '2027-01-24T08:07:00Z')).toEqual([]);
		expect(due(waits, '2027-01-25T08:07:00Z')[0].claims).toEqual([claim(168, kept_waiting_at)]);
		const asked = { ...waits, sent: [claim(168), claim(168, kept_waiting_at)] };
		expect(due(asked, '2027-02-01T08:07:00Z')).toEqual([]);
	});

	it('is silent when turned off, for a queue, after an answer and once the ad is gone', () => {
		const at = '2027-01-17T08:07:00Z';
		expect(due(applied, at, 0)).toEqual([]);
		expect(due({ ...applied, sources: ['qasa', 'simrishamns_bostader'] }, at)).toEqual([]);
		expect(due({ ...applied, status: 'rejected' }, at)).toEqual([]);
		expect(due({ ...applied, removed_at: at }, at).map(({ kind }) => kind)).toEqual(['removed']);
	});
});
