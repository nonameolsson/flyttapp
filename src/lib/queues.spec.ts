import { describe, expect, it } from 'vitest';
import {
	addMonths,
	alreadyNoted,
	countOverdue,
	daysBetween,
	formatTimeInQueue,
	groupByMember,
	nextRenewal,
	parseQueueForm,
	parseQueueUrl,
	queueName,
	queueReminderNotice,
	queuesAnswer,
	queueState,
	queueUrl,
	renewalChoice,
	type QueueOnUs,
	timeInQueue,
	todayIn
} from './queues.ts';

const queue = (over: Partial<Parameters<typeof nextRenewal>[0]> = {}) => ({
	joined_on: '2024-03-15',
	last_renewed_on: null,
	renew_every_months: 12,
	...over
});

describe('addMonths', () => {
	it('adds months and years', () => {
		expect(addMonths('2024-03-15', 1)).toBe('2024-04-15');
		expect(addMonths('2024-11-30', 3)).toBe('2025-02-28');
		expect(addMonths('2024-03-15', 24)).toBe('2026-03-15');
	});

	it('ends on the last day of a short month, as Postgres does', () => {
		expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
		expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
		expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
		expect(addMonths('2024-08-31', 1)).toBe('2024-09-30');
	});
});

describe('nextRenewal and queueState', () => {
	it('counts from the join date until the first renewal', () => {
		expect(nextRenewal(queue())).toBe('2025-03-15');
	});

	it('counts from the last renewal after one', () => {
		expect(nextRenewal(queue({ last_renewed_on: '2025-03-01' }))).toBe('2026-03-01');
	});

	it('has no date when the queue never needs renewing', () => {
		expect(nextRenewal(queue({ renew_every_months: null }))).toBeNull();
		expect(queueState(queue({ renew_every_months: null }), '2025-03-15')).toBeNull();
	});

	it('is soon within 30 days, the day itself included, and overdue after', () => {
		expect(queueState(queue(), '2025-02-12')).toBe('ok');
		expect(queueState(queue(), '2025-02-13')).toBe('soon');
		expect(queueState(queue(), '2025-03-15')).toBe('soon');
		expect(queueState(queue(), '2025-03-16')).toBe('overdue');
	});

	it('clears the warning once renewed', () => {
		expect(queueState(queue({ last_renewed_on: '2025-03-20' }), '2025-03-20')).toBe('ok');
	});
});

describe('timeInQueue', () => {
	it('counts whole years and months', () => {
		expect(timeInQueue('2024-03-15', '2026-06-15')).toEqual({ years: 2, months: 3 });
		expect(timeInQueue('2024-03-15', '2026-06-14')).toEqual({ years: 2, months: 2 });
		expect(timeInQueue('2024-03-15', '2024-03-20')).toEqual({ years: 0, months: 0 });
	});

	it('counts a month from the 31st at the end of a short month', () => {
		expect(timeInQueue('2025-01-31', '2025-02-28')).toEqual({ years: 0, months: 1 });
		expect(timeInQueue('2025-01-31', '2025-02-27')).toEqual({ years: 0, months: 0 });
	});

	it('is written out in Swedish', () => {
		expect(formatTimeInQueue('2024-03-15', '2026-06-15')).toBe('I kön 2 år 3 mån');
		expect(formatTimeInQueue('2024-03-15', '2025-03-15')).toBe('I kön 1 år');
		expect(formatTimeInQueue('2024-03-15', '2024-11-15')).toBe('I kön 8 mån');
		expect(formatTimeInQueue('2024-03-15', '2024-03-15')).toBe('Ny i kön');
	});
});

describe('dates', () => {
	it('counts days between dates', () => {
		expect(daysBetween('2025-03-01', '2025-03-31')).toBe(30);
		expect(daysBetween('2025-03-31', '2025-03-01')).toBe(-30);
		// Across the switch to summer time.
		expect(daysBetween('2025-03-29', '2025-03-31')).toBe(2);
	});

	it("gives today in the member's time zone", () => {
		const lateEvening = new Date('2025-03-15T23:30:00Z');
		expect(todayIn('Europe/Stockholm', lateEvening)).toBe('2025-03-16');
		expect(todayIn('UTC', lateEvening)).toBe('2025-03-15');
		expect(todayIn('Not/AZone', lateEvening)).toBe('2025-03-16');
	});
});

describe('names and links', () => {
	const landlords = [
		{ id: 'exempel_bostader', name: 'Exempel Bostäder', website: 'https://exempel.se' }
	];

	it('takes the catalog name and website for a landlord queue', () => {
		const q = { landlord_id: 'exempel_bostader', name: null, url: null };
		expect(queueName(q, landlords)).toBe('Exempel Bostäder');
		expect(queueUrl(q, landlords)).toBe('https://exempel.se');
		expect(queueUrl({ ...q, url: 'https://exempel.se/login' }, landlords)).toBe(
			'https://exempel.se/login'
		);
	});

	it('takes the typed name for a queue outside the catalog', () => {
		const q = { landlord_id: null, name: 'Påhittade bostadsförmedlingen', url: null };
		expect(queueName(q, landlords)).toBe('Påhittade bostadsförmedlingen');
		expect(queueUrl(q, landlords)).toBeNull();
	});

	it('reads login pages as people type them', () => {
		expect(parseQueueUrl('')).toBeNull();
		expect(parseQueueUrl('exempel.se/login')).toBe('https://exempel.se/login');
		expect(parseQueueUrl('http://exempel.se')).toBe('https://exempel.se');
		expect(parseQueueUrl('https://exempel.se/a b')).toBeUndefined();
		expect(parseQueueUrl('inte en adress')).toBeUndefined();
		expect(parseQueueUrl('javascript:alert(1)')).toBeUndefined();
	});
});

describe('groupByMember', () => {
	it('groups by member and puts the next renewal first', () => {
		const members = [{ id: 'a' }, { id: 'b' }];
		const queues = [
			{ id: '1', user_id: 'a', ...queue({ renew_every_months: null }) },
			{ id: '2', user_id: 'a', ...queue({ joined_on: '2024-01-01' }) },
			{ id: '3', user_id: 'a', ...queue() }
		];
		const groups = groupByMember(queues, members);
		expect(groups.map((g) => g.queues.map((q) => q.id))).toEqual([['2', '3', '1'], []]);
		const held = groupByMember(queues, members, (q) => (q.id === '1' ? '2020-01-01' : null));
		expect(held[0].queues[0].id).toBe('1');
	});
});

describe('parseQueueForm', () => {
	const today = '2025-06-01';
	const members = ['member-a', 'member-b'];
	const landlordIds = ['exempel_bostader'];
	const form = (values: Record<string, string>) => {
		const data = new FormData();
		for (const [key, value] of Object.entries(values)) data.set(key, value);
		return data;
	};

	it('reads a catalog landlord queue; the landlord wins over a typed name', () => {
		const parsed = parseQueueForm(
			form({
				member: 'member-a',
				landlord_id: 'exempel_bostader',
				name: 'ignored',
				joined_on: '2024-03-15',
				renewal: '12',
				renew_every_months: '3'
			}),
			today,
			members,
			landlordIds
		);
		expect(parsed).toEqual({
			ok: true,
			value: {
				user_id: 'member-a',
				landlord_id: 'exempel_bostader',
				name: null,
				url: null,
				joined_on: '2024-03-15',
				renew_every_months: 12,
				never_renew: false,
				last_renewed_on: null,
				note: null
			}
		});
	});

	it('reads a named queue without renewal', () => {
		const parsed = parseQueueForm(
			form({ member: 'member-b', name: 'Påhittade kön', joined_on: '2024-03-15', url: 'kon.se' }),
			today,
			members,
			landlordIds
		);
		expect(parsed.ok && parsed.value).toMatchObject({
			name: 'Påhittade kön',
			landlord_id: null,
			url: 'https://kon.se',
			renew_every_months: null
		});
	});

	it('tells "not needed" from "not known"', () => {
		const answer = (renewal: Record<string, string>) => {
			const parsed = parseQueueForm(
				form({
					member: 'member-a',
					landlord_id: 'other',
					name: 'Kön',
					joined_on: '2024-03-15',
					...renewal
				}),
				today,
				members,
				landlordIds
			);
			return parsed.ok
				? [parsed.value.renew_every_months, parsed.value.never_renew]
				: parsed.errors;
		};
		expect(answer({ renewal: 'never' })).toEqual([null, true]);
		expect(answer({ renewal: 'unknown' })).toEqual([null, false]);
		expect(answer({ renewal: 'other', renew_every_months: '3' })).toEqual([3, false]);
		expect(answer({ renewal: 'other' })).toEqual({ renew_every_months: 'required' });
		// A page opened before the question had named answers.
		expect(answer({ renew_every_months: '12' })).toEqual([12, false]);
		expect(answer({})).toEqual([null, false]);
	});

	it('refuses missing and wrong values', () => {
		const parsed = parseQueueForm(
			form({
				member: 'someone-else',
				landlord_id: 'unknown',
				joined_on: '2025-07-01',
				renew_every_months: '40',
				last_renewed_on: '2025-13-01',
				url: 'not a url',
				note: 'Personnummer 19900101-1234'
			}),
			today,
			members,
			landlordIds
		);
		expect(parsed).toEqual({
			ok: false,
			errors: {
				member: 'required',
				queue: 'invalid',
				url: 'invalid',
				joined_on: 'future',
				renew_every_months: 'invalid',
				last_renewed_on: 'invalid',
				note: 'personnummer'
			}
		});
	});

	it('needs a landlord or a name, and a renewal not before joining', () => {
		const parsed = parseQueueForm(
			form({ member: 'member-a', joined_on: '2024-03-15', last_renewed_on: '2024-01-01' }),
			today,
			members,
			landlordIds
		);
		expect(parsed).toEqual({
			ok: false,
			errors: { queue: 'required', last_renewed_on: 'invalid' }
		});
	});
});

describe('renewalChoice', () => {
	it('names the usual intervals and the two without one', () => {
		expect([12, 6, 24, 3].map((months) => renewalChoice(months))).toEqual([
			'12',
			'6',
			'24',
			'other'
		]);
		expect(renewalChoice(null, true)).toBe('never');
		expect(renewalChoice(null)).toBe('unknown');
	});
});

describe('alreadyNoted', () => {
	const noted = [
		{ id: '1', user_id: 'a', landlord_id: 'x', name: null },
		{ id: '2', user_id: 'a', landlord_id: null, name: 'Kommunens kö' }
	];

	it('finds the same landlord or name for the same member only', () => {
		expect(alreadyNoted({ user_id: 'a', landlord_id: 'x', name: null }, noted)).toBe(true);
		expect(alreadyNoted({ user_id: 'b', landlord_id: 'x', name: null }, noted)).toBe(false);
		expect(alreadyNoted({ user_id: 'a', landlord_id: null, name: 'kommunens KÖ ' }, noted)).toBe(
			true
		);
		expect(alreadyNoted({ user_id: 'a', landlord_id: null, name: 'En annan' }, noted)).toBe(false);
	});

	it('leaves out the queue being changed', () => {
		expect(alreadyNoted({ user_id: 'a', landlord_id: 'x', name: null }, noted, '1')).toBe(false);
	});
});

describe('queueReminderNotice', () => {
	const due = { id: 'q1', name: 'Exempel Bostäder', url: null, due_on: '2027-01-15' };

	it('asks the member to log in by the date', () => {
		expect(queueReminderNotice({ ...due, lead_days: [30, 7] }, 'sv')).toEqual({
			title: 'Dags att förnya din köplats',
			body: 'Logga in hos Exempel Bostäder senast 15 januari 2027 så att du behåller din kötid.',
			url: '/search/queues',
			tag: 'queue-q1',
			kind: 'queue',
			listingId: null
		});
		expect(queueReminderNotice({ ...due, lead_days: [0] }, 'en').body).toBe(
			'Log in to Exempel Bostäder by 15 January 2027 to keep your place in the queue.'
		);
	});

	it('says so when the date has passed', () => {
		expect(queueReminderNotice({ ...due, lead_days: [0, -7] }, 'sv').title).toBe(
			'Köplatsen är inte förnyad'
		);
	});
});

describe('queuesAnswer', () => {
	const me = 'alex';
	const row = (user_id: string, name: string, last: string | null): QueueOnUs => ({
		user_id,
		name,
		landlord_id: null,
		joined_on: '2021-03-01',
		renew_every_months: last ? 12 : null,
		last_renewed_on: last
	});
	const answer = (...queues: QueueOnUs[]) =>
		queuesAnswer(queues, {
			me,
			members: [
				{ id: 'alex', name: 'Alex' },
				{ id: 'sam', name: 'Sam' }
			],
			landlords: [],
			today: '2027-01-01',
			language: 'sv'
		});
	const plain = (text: string) => text.replaceAll('\u00a0', ' ');

	it('counts when nothing is due, also the queues of the other member', () => {
		expect(answer(row(me, 'A', '2026-12-20'), row(me, 'B', null))).toEqual({
			answer: 'Du står i 2 köer',
			late: false
		});
		expect(answer(row('sam', 'A', null)).answer).toBe('Sam står i en kö');
		expect(answer(row(me, 'A', null), row('sam', 'B', null), row('sam', 'C', null)).answer).toBe(
			'Du står i en kö · Sam står i 2 köer'
		);
	});

	it('names the queue to renew within 30 days', () => {
		const soon = answer(row(me, 'Exempelkö', '2026-01-20'), row(me, 'B', null));
		expect(plain(soon.answer)).toBe('Förnya Exempelkö senast 20 januari 2027');
		expect(soon.late).toBe(false);
		expect(answer(row('sam', 'Exempelkö', '2026-01-01')).answer).toBe(
			'Sam: Förnya Exempelkö i dag'
		);
	});

	it('puts what is overdue first, and says whose it is when it is not your own', () => {
		const mine = answer(row(me, 'Exempelkö', '2025-12-20'), row(me, 'B', '2026-01-05'));
		expect(plain(mine.answer)).toBe('Exempelkö skulle ha förnyats 20 december 2026');
		expect(mine.late).toBe(true);
		expect(answer(row('sam', 'A', '2025-12-20'), row('sam', 'B', '2025-12-21')).answer).toBe(
			'Sam: 2 köer skulle ha förnyats'
		);
		expect(answer(row(me, 'A', '2025-12-20'), row('sam', 'B', '2025-12-21')).answer).toBe(
			'2 köer skulle ha förnyats'
		);
	});

	it('says what noting queues is good for when there are none', () => {
		expect(answer()).toEqual({ answer: 'Notera dem och bli påmind i tid', late: false });
	});
});

describe('countOverdue', () => {
	it('leaves out queues that are not due or never need renewing', () => {
		expect(
			countOverdue(
				[queue(), queue({ renew_every_months: null }), queue({ last_renewed_on: '2025-03-10' })],
				'2025-04-01'
			)
		).toBe(1);
	});
});
