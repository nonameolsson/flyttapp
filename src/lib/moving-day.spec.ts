import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '#lib/paraglide/runtime.js';
import {
	lastSeen,
	nextEnd,
	quickKey,
	readCode,
	roomNamed,
	roomsInUse,
	shownDone,
	shownTicks,
	unpackGroups,
	unpackOffered,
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

describe('shownDone', () => {
	const none = { out_at: null, out_by: null, in_at: null, in_by: null };
	const open = { ...none, done_as: null, done_at: null, done_by: null };
	const AT = '2027-03-02T10:00:00Z';
	const LATER = '2027-03-02T12:00:00Z';
	const stored = {
		...open,
		out_at: AT,
		in_at: AT,
		done_as: 'stored' as const,
		done_at: AT,
		done_by: 'bea'
	};
	const change = (as: 'unpacked' | null, at: string, was?: string) => ({
		'done:b': { type: 'done' as const, id: 'b', as, at, was }
	});

	it('lets an unpacked box be in the new home before it is sent', () => {
		const { ticks, done } = shownDone(open, change('unpacked', AT), 'b');
		expect(done).toEqual({ as: 'unpacked', at: AT, by: null, waiting: true });
		expect(ticks.in?.at).toBe(AT);
		expect(ticks.out?.at).toBe(AT);
	});

	it('keeps the latest decision', () => {
		expect(shownDone(stored, change('unpacked', LATER), 'b').done?.as).toBe('unpacked');
		const newer = { ...stored, done_at: LATER };
		expect(shownDone(newer, change('unpacked', AT), 'b').done?.as).toBe('stored');
		expect(shownDone(newer, change(null, LATER, AT), 'b').done?.as).toBe('stored');
	});

	it('opens a box again, and takes back its coming when only that said so', () => {
		expect(shownDone(stored, change(null, LATER, AT), 'b')).toEqual({
			ticks: { out: null, in: null },
			done: null
		});
		const came = { ...stored, out_at: '2027-03-01T08:00:00Z', in_at: '2027-03-01T09:00:00Z' };
		expect(shownDone(came, change(null, LATER, AT), 'b').ticks.in?.at).toBe('2027-03-01T09:00:00Z');
	});

	it('is not unpacked when it never came', () => {
		const quick = {
			'tick:box:b:in': {
				type: 'tick' as const,
				what: 'box' as const,
				id: 'b',
				end: 'in' as const,
				at: null
			}
		};
		expect(shownDone(stored, quick, 'b').done).toBeNull();
	});
});

describe('unpackGroups', () => {
	const box = (number: number, room: string | null, first = false, done = false) => ({
		number,
		room,
		first,
		done: done ? { as: 'unpacked' as const, at: '', by: null, waiting: false } : null
	});

	it('opens what is first, then where they sleep, wash and eat, and storage last', () => {
		const groups = unpackGroups([
			box(1, 'Förråd'),
			box(2, 'Vardagsrum'),
			box(3, null),
			box(4, 'Kök'),
			box(5, 'Badrum'),
			box(6, 'Sovrum 2'),
			box(7, 'Sovrum 1'),
			box(8, 'Kök', true),
			box(9, 'kök'),
			box(10, 'Kök', true, true)
		]);
		expect(groups.map(({ first, room }) => (first ? '!' : room))).toEqual([
			'!',
			'Sovrum 1',
			'Sovrum 2',
			'Badrum',
			'Kök',
			'Vardagsrum',
			null,
			'Förråd'
		]);
		const kitchen = groups.find(({ room }) => room === 'Kök');
		expect(kitchen?.boxes.map(({ number }) => number)).toEqual([4, 9]);
		expect(kitchen?.alsoFirst).toBe(1);
	});
});

describe('unpackOffered', () => {
	const closed = { ticks: { out: null, in: null } };
	const came = { ticks: { out: null, in: { at: '', by: null, waiting: false } } };

	it('waits for the day of the move or the first box', () => {
		expect(unpackOffered('2027-03-01', '2027-02-28', [closed])).toBe(false);
		expect(unpackOffered('2027-03-01', '2027-03-01', [closed])).toBe(true);
		expect(unpackOffered('2027-03-01', '2027-02-28', [closed, came])).toBe(true);
		expect(unpackOffered(null, '2027-03-01', [closed])).toBe(false);
		expect(unpackOffered('2027-03-01', '2027-03-01', [])).toBe(false);
	});
});
