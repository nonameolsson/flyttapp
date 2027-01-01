import { describe, expect, it } from 'vitest';
import { calendarFile, googleCalendarUrl } from './ics.ts';
import type { AnsweredPart } from './invite.ts';
import { forCalendar, partEvent } from './invite-calendar.ts';

const page = { url: 'https://example.com/helpers/made-up', host: 'example.com' };
/** As my_move_answer() gives it; made up. */
const part = (values: Partial<AnsweredPart> = {}) =>
	({
		id: 'p1',
		kind: 'out',
		name: null,
		day: '2031-03-29',
		starts_at: '09:00',
		ends_at: '12:00',
		town: 'Exempelby',
		from: null,
		to: null,
		addresses: [],
		stay: null,
		was: null,
		...values
	}) as AnsweredPart;

describe('the calendar', () => {
	it('has the right hour on both sides of summer time', () => {
		// Summer time starts on 30 March 2031 and ends on 26 October.
		const utc = (day: string) => {
			const { when } = partEvent(part({ day }), page, 'sv');
			return 'start' in when ? when.start.toISOString() : null;
		};
		expect(utc('2031-03-29')).toBe('2031-03-29T08:00:00.000Z');
		expect(utc('2031-03-30')).toBe('2031-03-30T07:00:00.000Z');
		expect(utc('2031-10-25')).toBe('2031-10-25T07:00:00.000Z');
		expect(utc('2031-10-26')).toBe('2031-10-26T08:00:00.000Z');
	});

	it('is the time this friend can, and a whole day when there is none', () => {
		const mine = partEvent(part({ stay: { from: null, until: '10:30' } }), page, 'sv').when;
		expect('end' in mine && mine.end.toISOString()).toBe('2031-03-29T09:30:00.000Z');
		expect(partEvent(part({ starts_at: null, ends_at: null }), page, 'sv').when).toEqual({
			day: '2031-03-29'
		});
		const open = partEvent(part({ ends_at: null }), page, 'sv');
		expect('end' in open.when && open.when.end.toISOString()).toBe('2031-03-29T10:00:00.000Z');
		expect(open.description).toContain('inte bestämd');
	});

	it('has the address only when the page shows it', () => {
		expect(partEvent(part(), page, 'sv').location).toBe('Exempelby');
		const addresses = [{ street: 'Exempelgatan 1', town: 'Exempelby', parking: 'På gården' }];
		const shown = partEvent(part({ addresses }), page, 'sv');
		expect(shown.location).toBe('Exempelgatan 1, Exempelby');
		expect(shown.description).toContain('På gården');
	});

	it('leaves out what has been, and a day that the friend has not said yes to', () => {
		const moved = part({ id: 'p2', was: { day: '2031-03-22', starts_at: '09:00' } });
		const later = part({ id: 'p3', was: { day: '2031-03-29', starts_at: '08:00' } });
		const over = part({ id: 'p4', day: '2031-03-01' });
		const ids = forCalendar([part(), moved, later, over], '2031-03-20').map(({ id }) => id);
		expect(ids).toEqual(['p1', 'p3']);
	});

	it('is a file with every part, and a link for Google Calendar', () => {
		const events = [part(), part({ id: 'p2', starts_at: null, ends_at: null })].map((one) => ({
			...partEvent(one, page, 'en'),
			sequence: 7
		}));
		const file = calendarFile(events, 'Move', new Date('2031-03-01T00:00:00Z'));
		expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
		expect(file).toContain('UID:move-p1@example.com\r\n');
		expect(file).toContain('SEQUENCE:7\r\n');
		expect(file).toContain('DTSTART;VALUE=DATE:20310329\r\nDTEND;VALUE=DATE:20310330\r\n');
		const google = new URL(googleCalendarUrl(events[0]));
		expect(google.searchParams.get('dates')).toBe('20310329T080000Z/20310329T110000Z');
		expect(new URL(googleCalendarUrl(events[1])).searchParams.get('dates')).toBe(
			'20310329/20310330'
		);
	});
});
