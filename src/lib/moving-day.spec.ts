import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '#lib/paraglide/runtime.js';
import {
	lastSeen,
	nextEnd,
	quickKey,
	readCode,
	roomNamed,
	roomsInUse,
	shownTicks,
	ticksOffered,
	ticksOut,
	type End,
	type TickChange,
	type TickRow
} from './moving-day.ts';

const listing = '00000000-0000-4000-8000-000000000001';
const none: TickRow = { out_at: null, out_by: null, in_at: null, in_by: null };
const [ten, eleven, noon] = ['10', '11', '12'].map((hour) => `2027-03-01T${hour}:00:00.000Z`);

const tick = (end: End, at: string | null, was?: string): TickChange => ({
	type: 'tick',
	what: 'box',
	id: 'a',
	end,
	at,
	was
});
const show = (row: TickRow, ...changes: TickChange[]) =>
	shownTicks(row, Object.fromEntries(changes.map((one) => [quickKey(one), one])), 'box', 'a');

beforeEach(() => {
	void setLocale('sv', { reload: false });
});

describe('rooms', () => {
	const rooms = [
		{ name: 'Sovrum 10', letter: 'S10' },
		{ name: 'Kök', letter: 'K' },
		{ name: 'Sovrum 2', letter: 'S2' },
		{ name: 'Kontor', letter: 'KO' }
	];

	it('are the same however they are written', () => {
		expect(roomNamed(rooms, ' KÖK ')?.letter).toBe('K');
		expect(roomNamed(rooms, 'Hall')).toBeNull();
		expect(roomNamed(rooms, null)).toBeNull();
	});

	it('get a sign when a box goes there, in the order of their letters', () => {
		const boxes = ['Sovrum 10', 'kök', null, 'Sovrum 2', 'Kök'].map((room) => ({ room }));
		expect(roomsInUse(rooms, boxes).map((room) => room.letter)).toEqual(['K', 'S2', 'S10']);
	});
});

describe('readCode', () => {
	const at = (path: string) => readCode(`https://flyttapp.example${path}`, listing);

	it('reads this move’s box, whatever address the app had then', () => {
		expect(at(`/listings/${listing}/move/boxes?box=12`)).toEqual({ number: 12 });
		expect(readCode(`http://localhost:5173/listings/${listing}/move/boxes?box=3`, listing)).toEqual(
			{ number: 3 }
		);
	});

	it('opens nothing for other codes', () => {
		expect(at('/listings/00000000-0000-4000-8000-000000000002/move/boxes?box=12')).toBe(
			'other_move'
		);
		expect(at(`/listings/${listing}/move/boxes?box=0`)).toBe('other');
		expect(at(`/listings/${listing}/move/boxes`)).toBe('other');
		expect(at(`/listings/${listing}`)).toBe('other');
		expect(readCode('WIFI:S:Hemma;T:WPA;P:hemligt;;', listing)).toBe('other');
		expect(readCode('', listing)).toBe('other');
	});
});

describe('shownTicks', () => {
	it('shows an unsent tick as waiting, and one in the new home as out too', () => {
		expect(show(none, tick('out', ten))).toEqual({
			out: { at: ten, by: null, waiting: true },
			in: null
		});
		const arrived = show(none, tick('in', ten));
		expect(arrived.in?.at).toBe(ten);
		expect(arrived.out).toEqual(arrived.in);
	});

	it('keeps the first tick', () => {
		const row = { ...none, out_at: ten, out_by: 'bea' };
		expect(show(row, tick('out', eleven)).out).toEqual({ at: ten, by: 'bea', waiting: false });
	});

	it('takes back as the database does', () => {
		const both = { out_at: ten, out_by: 'a', in_at: eleven, in_by: 'a' };
		expect(show(both, tick('in', null, eleven))).toMatchObject({ out: { at: ten }, in: null });
		expect(show(both, tick('out', null, eleven))).toEqual({ out: null, in: null });
		const implied = { ...both, in_at: ten };
		expect(show(implied, tick('in', null, ten))).toEqual({ out: null, in: null });
	});

	it('leaves a tick newer than those the member saw', () => {
		const later = { out_at: ten, out_by: 'a', in_at: noon, in_by: 'bea' };
		expect(show(later, tick('out', null, ten)).in?.by).toBe('bea');
	});

	it('takes back up to the newest that goes', () => {
		const both = show({ out_at: ten, out_by: 'a', in_at: eleven, in_by: 'a' });
		expect(lastSeen(both, 'out')).toBe(eleven);
		expect(lastSeen(both, 'in')).toBe(eleven);
		expect(lastSeen(show(none), 'out')).toBeUndefined();
	});
});

describe('what a box offers', () => {
	const item = (row: Partial<TickRow>) => ({ ticks: show({ ...none, ...row }) });

	it('is out, then in, then nothing', () => {
		expect(nextEnd(show(none))).toBe('out');
		expect(nextEnd(show({ ...none, out_at: ten }))).toBe('in');
		expect(nextEnd(show({ ...none, out_at: ten, in_at: ten }))).toBeNull();
	});

	it('comes near the day, or once something is ticked', () => {
		expect(ticksOffered('2027-03-01', '2027-02-26', [item({})])).toBe(false);
		expect(ticksOffered('2027-03-01', '2027-02-27', [item({})])).toBe(true);
		expect(ticksOffered('2027-03-01', '2027-03-20', [item({})])).toBe(true);
		expect(ticksOffered(null, '2027-03-01', [item({})])).toBe(false);
		expect(ticksOffered(null, '2027-03-01', [item({ out_at: ten })])).toBe(true);
	});

	it('says nothing about the old home when only the new one is ticked', () => {
		expect(ticksOut([item({ out_at: ten, in_at: ten }), item({})])).toBe(false);
		expect(ticksOut([item({ out_at: ten }), item({})])).toBe(true);
	});
});
