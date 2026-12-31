import { describe, expect, it } from 'vitest';
import {
	currentStatus,
	isSameStatus,
	instantToLocal,
	localToInstant,
	nextStep,
	parseNoteForm,
	parseStatusForm,
	stepIndex,
	stepsTaken,
	viewingIcs
} from './status.ts';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

describe('currentStatus', () => {
	it('is null without changes', () => {
		expect(currentStatus([])).toBeNull();
	});

	it('picks the latest change whatever the order', () => {
		const history = [
			{ status: 'applied', changed_at: '2026-12-19T10:00:00Z' },
			{ status: 'viewing_booked', changed_at: '2026-12-20T09:00:00Z' },
			{ status: 'saved', changed_at: '2026-12-18T08:00:00Z' }
		];
		expect(currentStatus(history)?.status).toBe('viewing_booked');
	});
});

describe('localToInstant', () => {
	it('reads Stockholm winter and summer time', () => {
		expect(localToInstant('2027-01-10T14:00', 'Europe/Stockholm')).toBe('2027-01-10T13:00:00.000Z');
		expect(localToInstant('2027-07-10T14:00', 'Europe/Stockholm')).toBe('2027-07-10T12:00:00.000Z');
	});

	it('handles the day daylight saving starts', () => {
		expect(localToInstant('2027-03-28T12:00', 'Europe/Stockholm')).toBe('2027-03-28T10:00:00.000Z');
	});

	it('refuses invalid values', () => {
		expect(localToInstant('2027-02-30T10:00', 'Europe/Stockholm')).toBeNull();
		expect(localToInstant('2027-01-10 14:00', 'Europe/Stockholm')).toBeNull();
		expect(localToInstant('', 'Europe/Stockholm')).toBeNull();
	});

	it('round-trips through instantToLocal', () => {
		const instant = localToInstant('2027-10-31T09:30', 'Europe/Stockholm')!;
		expect(instantToLocal(instant, 'Europe/Stockholm')).toBe('2027-10-31T09:30');
	});
});

describe('parseStatusForm', () => {
	it('accepts known statuses only', () => {
		expect(parseStatusForm(form({ status: 'applied' }), 'Europe/Stockholm')).toEqual({
			status: 'applied',
			viewing_at: null,
			answer_by: null
		});
		expect(parseStatusForm(form({ status: 'maybe' }), 'Europe/Stockholm')).toBeNull();
	});

	it('keeps the viewing time only for a booked viewing', () => {
		expect(
			parseStatusForm(
				form({ status: 'viewing_booked', viewing_at: '2027-01-10T14:00' }),
				'Europe/Stockholm'
			)
		).toEqual({
			status: 'viewing_booked',
			viewing_at: '2027-01-10T13:00:00.000Z',
			answer_by: null
		});
		expect(
			parseStatusForm(form({ status: 'saved', viewing_at: '2027-01-10T14:00' }), 'Europe/Stockholm')
		).toEqual({ status: 'saved', viewing_at: null, answer_by: null });
		expect(
			parseStatusForm(form({ status: 'viewing_booked', viewing_at: 'soon' }), 'Europe/Stockholm')
		).toBeNull();
	});
});

describe('parseNoteForm', () => {
	it('trims and refuses empty or too long notes', () => {
		expect(parseNoteForm(form({ body: '  Ring om parkering  ' }))).toBe('Ring om parkering');
		expect(parseNoteForm(form({ body: '   ' }))).toBeNull();
		expect(parseNoteForm(form({ body: 'x'.repeat(5001) }))).toBeNull();
	});
});

describe('viewingIcs', () => {
	const ics = viewingIcs({
		uid: 'viewing-1@flyttapp',
		start: '2027-01-10T13:00:00.000Z',
		summary: 'Visning: Testgatan 1, Simrishamn',
		location: 'Testgatan 1; Simrishamn',
		url: 'https://example.com/listings/1',
		now: new Date('2026-12-19T10:00:00Z')
	});

	it('has a one-hour event in UTC with escaped text', () => {
		expect(ics).toContain('DTSTART:20270110T130000Z\r\n');
		expect(ics).toContain('DTEND:20270110T140000Z\r\n');
		expect(ics).toContain('SUMMARY:Visning: Testgatan 1\\, Simrishamn\r\n');
		expect(ics).toContain('LOCATION:Testgatan 1\\; Simrishamn\r\n');
		expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
	});

	it('folds long lines', () => {
		const long = viewingIcs({
			uid: 'x',
			start: '2027-01-10T13:00:00.000Z',
			summary: 'Visning: ' + 'Långgatan '.repeat(20),
			location: null,
			url: 'https://example.com'
		});
		for (const line of long.split('\r\n')) {
			expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
		}
		expect(long).not.toContain('LOCATION');
	});
});

describe('stepIndex', () => {
	it('places a status on the steps; endings and "new" reach none', () => {
		expect(stepIndex('saved')).toBe(0);
		expect(stepIndex('signed')).toBe(4);
		expect(stepIndex('new')).toBe(-1);
		expect(stepIndex('rejected')).toBe(-1);
	});
});

describe('nextStep', () => {
	it('moves one step along the search', () => {
		expect(nextStep('saved')).toBe('applied');
		expect(nextStep('applied')).toBe('viewing_booked');
		expect(nextStep('offered')).toBe('signed');
	});

	it('has no next step after a contract, an ending or before saving', () => {
		expect(nextStep('signed')).toBeNull();
		expect(nextStep('rejected')).toBeNull();
		expect(nextStep('new')).toBeNull();
	});
});

describe('isSameStatus', () => {
	it('compares the status and the viewing time as an instant', () => {
		expect(isSameStatus(null, { status: 'new', viewing_at: null, answer_by: null })).toBe(true);
		expect(isSameStatus(null, { status: 'saved', viewing_at: null, answer_by: null })).toBe(false);
		const booked = {
			status: 'viewing_booked' as const,
			viewing_at: '2027-01-10T13:00:00+00:00',
			answer_by: null
		};
		expect(
			isSameStatus(booked, { ...booked, viewing_at: '2027-01-10T13:00:00.000Z', answer_by: null })
		).toBe(true);
		expect(isSameStatus(booked, { ...booked, viewing_at: null, answer_by: null })).toBe(false);
	});
});

describe('the day to answer an offer by', () => {
	const parse = (values: Record<string, string>) =>
		parseStatusForm(form(values), 'Europe/Stockholm');

	it('is optional, and only an offer has one', () => {
		const offer = { status: 'offered', viewing_at: null };
		expect(parse({ status: 'offered' })).toEqual({ ...offer, answer_by: null });
		expect(parse({ status: 'offered', answer_by: '' })).toEqual({ ...offer, answer_by: null });
		expect(parse({ status: 'offered', answer_by: '2027-01-14' })).toEqual({
			...offer,
			answer_by: '2027-01-14'
		});
		expect(parse({ status: 'signed', answer_by: '2027-01-14' })).toMatchObject({
			answer_by: null
		});
	});

	it('is refused when it is not a day', () => {
		expect(parse({ status: 'offered', answer_by: '2027-02-30' })).toBeNull();
		expect(parse({ status: 'offered', answer_by: 'snart' })).toBeNull();
	});

	it('is a change of its own when moved', () => {
		const current = { status: 'offered' as const, viewing_at: null, answer_by: '2027-01-14' };
		expect(isSameStatus(current, { ...current })).toBe(true);
		expect(isSameStatus(current, { ...current, answer_by: '2027-01-20' })).toBe(false);
		expect(isSameStatus(current, { ...current, answer_by: null })).toBe(false);
	});
});

describe('stepsTaken', () => {
	it('leaves out a step that was skipped', () => {
		const history = [{ status: 'offered' }, { status: 'applied' }, { status: 'saved' }] as const;
		expect([...stepsTaken('offered', history)]).toEqual(['saved', 'applied']);
	});

	it('counts only the steps before the one the home is at', () => {
		const history = [{ status: 'saved' }, { status: 'applied' }] as const;
		expect([...stepsTaken('saved', history)]).toEqual([]);
	});

	it('keeps the steps on the way to an ending', () => {
		const history = [{ status: 'rejected' }, { status: 'applied' }, { status: 'saved' }] as const;
		expect([...stepsTaken('rejected', history)]).toEqual(['saved', 'applied']);
	});

	it('ticks the step the home is at while another one waits to be saved', () => {
		const history = [{ status: 'offered' }, { status: 'saved' }] as const;
		expect([...stepsTaken('offered', history, true)]).toEqual(['saved', 'offered']);
	});
});
