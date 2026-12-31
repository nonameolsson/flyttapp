import { describe, expect, it } from 'vitest';
import { seenHomes, sortOngoing, type OngoingHome } from './ongoing.ts';

const zone = 'Europe/Stockholm';
const now = new Date('2027-01-15T09:00:00Z');

const home = (id: string, fields: Partial<OngoingHome> = {}): OngoingHome => ({
	id,
	title: null,
	address: `Exempelgatan ${id}`,
	type: 'apartment',
	rent_sek: 8000,
	rooms: 3,
	closes_at: null,
	image: null,
	byQueue: false,
	adGone: false,
	status: 'saved',
	changedAt: '2027-01-10T09:00:00Z',
	viewingAt: null,
	answerBy: null,
	notInterested: false,
	rated: false,
	mean: null,
	...fields
});

const sorted = (...homes: OngoingHome[]) => sortOngoing(homes, zone, now);
const steps = (...homes: OngoingHome[]) =>
	sorted(...homes).todo.map(({ kind, home: { id }, today }) => [id, kind, today]);

describe('sortOngoing', () => {
	it('puts today first, then the days in order, and a viewing without a time last', () => {
		expect(
			steps(
				home('when', { status: 'viewing_booked' }),
				home('apply', { closes_at: '2027-01-20' }),
				home('tomorrow', { status: 'viewing_booked', viewingAt: '2027-01-16T12:00:00Z' }),
				home('noday', { status: 'offered' }),
				home('offer', { status: 'offered', answerBy: '2027-01-15' })
			)
		).toEqual([
			['offer', 'answer', true],
			['noday', 'answer', false],
			['tomorrow', 'viewing', false],
			['apply', 'apply', false],
			['when', 'when', false]
		]);
	});

	it('asks for a rating once the viewing is over, and waits once it is given', () => {
		const seen = { status: 'viewing_booked', viewingAt: '2027-01-14T12:00:00Z' } as const;
		expect(steps(home('a', seen))).toEqual([['a', 'rate', false]]);
		const after = sorted(home('a', { ...seen, rated: true }));
		expect(after.todo).toEqual([]);
		expect(after.waiting.map(({ id }) => id)).toEqual(['a']);
	});

	it('keeps the checklist for three hours after the viewing starts', () => {
		const at = (viewingAt: string) => steps(home('a', { status: 'viewing_booked', viewingAt }));
		expect(at('2027-01-15T06:30:00Z')).toEqual([['a', 'viewing', true]]);
		expect(at('2027-01-15T05:30:00Z')).toEqual([['a', 'rate', false]]);
	});

	it('counts the day where the reader is', () => {
		// 23:30 in Stockholm the day before.
		const late = new Date('2027-01-14T22:30:00Z');
		const [step] = sortOngoing([home('a', { closes_at: '2027-01-15' })], zone, late).todo;
		expect(step.today).toBe(false);
	});

	it('lists a saved home without a day ahead by itself', () => {
		const { todo, saved } = sorted(home('a'), home('b', { closes_at: '2027-01-14' }));
		expect(todo).toEqual([]);
		expect(saved.map(({ id }) => id)).toEqual(['a', 'b']);
	});

	it('sorts the rest by how far they have come, and leaves out what is new', () => {
		const { waiting, signed, ended } = sorted(
			home('a', { status: 'applied', changedAt: '2027-01-02T09:00:00Z' }),
			home('b', { status: 'applied' }),
			home('c', { status: 'signed' }),
			home('d', { status: 'rejected' }),
			home('e', { status: 'declined' }),
			home('f', { status: 'new' })
		);
		expect(waiting.map(({ id }) => id)).toEqual(['b', 'a']);
		expect(signed.map(({ id }) => id)).toEqual(['c']);
		expect(ended.map(({ id }) => id)).toEqual(['d', 'e']);
	});
});

describe('seenHomes', () => {
	it('are those with a viewing behind them or a rating, still open', () => {
		expect(
			seenHomes(
				[
					home('over', { status: 'viewing_booked', viewingAt: '2027-01-14T12:00:00Z' }),
					home('ahead', { status: 'viewing_booked', viewingAt: '2027-01-20T12:00:00Z' }),
					home('rated', { status: 'applied', rated: true, changedAt: '2027-01-12T09:00:00Z' }),
					home('no', { status: 'declined', rated: true })
				],
				now
			).map(({ id }) => id)
		).toEqual(['rated', 'over']);
	});
});
