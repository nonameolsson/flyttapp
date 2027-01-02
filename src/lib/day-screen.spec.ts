import { describe, expect, it } from 'vitest';
import doorCode from '../routes/(app)/listings/[id]/move/day/DoorCode.svelte?raw';
import {
	comerSays,
	crewNow,
	dayAddresses,
	dayAt,
	dayCopy,
	dayCopyKey,
	dayEntries,
	dayOwnKey,
	daySpan,
	dayTicksKey,
	dropKeptDays,
	keepDayCopy,
	keepDayOwn,
	keepTicks,
	hereEarlier,
	hereKey,
	keptThrough,
	leftToPrepare,
	mapsLink,
	nextUp,
	parseDayOwn,
	parseTick,
	parseTicks,
	tickBody,
	tickedAt,
	vanSeen,
	withHere,
	withTicks,
	type Comer,
	type DayCopy,
	type DayPart,
	type DayState,
	type DayTask
} from './day-screen.ts';

const DAY = '2027-02-01';
const ID = '00000000-0000-4000-8000-000000000001';

const task = (over: Partial<DayTask> = {}): DayTask => ({
	id: ID,
	kind: 'custom',
	title: 'Bilen kommer',
	due_on: DAY,
	at_time: null,
	assignee_id: null,
	home_of: null,
	note: null,
	done_at: null,
	contact_id: null,
	...over
});
const part = (over: Partial<DayPart> = {}): DayPart => ({
	id: 'out',
	kind: 'out',
	name: null,
	day: DAY,
	starts_at: '09:00:00',
	ends_at: null,
	town: 'Exempelstad',
	street: 'Exempelgatan 1',
	parking: null,
	floor: 3,
	lift: false,
	needed: null,
	coming: [],
	...over
});
const state = (over: Partial<DayState> = {}): DayState => ({
	moveOn: DAY,
	newAddress: null,
	tasks: [],
	parts: [],
	contacts: [],
	boxes: null,
	inspection: null,
	print: false,
	van: null,
	...over
});
const copy = (over: Partial<DayState> = {}): DayCopy => ({
	listing: { id: 'home', title: null, address: 'Provvägen 2', type: 'apartment' },
	day: state(over),
	timeZone: 'Europe/Stockholm',
	members: { a: 'Alex', s: 'sam@example.com' },
	userId: 'a'
});

describe('daySpan', () => {
	it('takes in moving out the day before, but not cleaning or a day far off', () => {
		expect(daySpan(DAY, [])).toEqual({ first: DAY, last: DAY });
		expect(
			daySpan(DAY, [
				{ kind: 'out', day: '2027-01-31' },
				{ kind: 'clean', day: '2027-02-02' },
				{ kind: 'in', day: '2027-02-20' }
			])
		).toEqual({ first: '2027-01-31', last: DAY });
	});
});

describe('dayEntries', () => {
	it('sorts parts and tasks by time, what has none last, and leaves other days out', () => {
		const days = dayEntries({
			moveOn: DAY,
			parts: [part()],
			tasks: [
				task({ id: 'any' }),
				task({ id: 'keys', at_time: '08:30:00' }),
				task({ id: 'same', at_time: '09:00:00' }),
				task({ id: 'later', due_on: '2027-02-08' }),
				task({ id: 'undated', due_on: null })
			]
		});
		expect(days).toHaveLength(1);
		expect(days[0].entries.map(({ id, from }) => [id, from])).toEqual([
			['keys', '08:30'],
			['same', '09:00'],
			['out', '09:00'],
			['any', null]
		]);
	});
});

describe('nextUp', () => {
	const days = (tasks: DayTask[], parts: DayPart[] = []) =>
		dayEntries({ moveOn: DAY, tasks, parts });
	/** What leads, how it stands, what goes on, what follows and what was not ticked. */
	const at = (time: string, list: ReturnType<typeof days>, today = DAY) => {
		const { next, going, then, missed } = nextUp(list, today, time);
		return [next?.entry.id, next?.state, going?.id, then?.id, missed?.id];
	};
	const keys = (over: Partial<DayTask> = {}) => task({ id: 'keys', at_time: '10:00', ...over });
	const parts = [
		part({ ends_at: '12:00' }),
		part({ id: 'in', kind: 'in', starts_at: '13:00', ends_at: '16:00' })
	];
	const no = undefined;
	it('follows the clock, and says what goes on meanwhile', () => {
		const plan = days([keys(), task({ id: 'any' })], parts);
		expect(at('07:00', plan)).toEqual(['out', 'next', no, no, no]);
		expect(at('09:30', plan)).toEqual(['out', 'now', no, 'keys', no]);
		expect(at('10:05', plan)).toEqual(['keys', 'now', 'out', 'in', no]);
	});
	it('leads with what is on when a task was done without a tick', () => {
		const plan = days([keys(), task({ id: 'any' })], parts);
		expect(at('11:00', plan)).toEqual(['out', 'now', no, 'in', 'keys']);
		expect(at('12:30', plan)).toEqual(['in', 'next', no, no, 'keys']);
		expect(at('15:00', plan)).toEqual(['in', 'now', no, no, 'keys']);
		expect(at('21:00', plan)).toEqual(['keys', 'late', no, no, no]);
		expect(at('08:00', plan, '2027-02-02')).toEqual(['keys', 'late', no, no, no]);
	});
	it('goes on when the task is ticked', () => {
		const plan = days([keys({ done_at: 'x' }), task({ id: 'any' })], parts);
		expect(at('10:05', plan)).toEqual(['out', 'now', no, 'in', no]);
		expect(at('17:00', plan)).toEqual(['any', 'next', no, no, no]);
	});
	it('puts the keys before what begins at the same time', () => {
		const plan = days([keys()], [part({ id: 'in', kind: 'in', starts_at: '10:00' })]);
		expect(at('10:00', plan)).toEqual(['keys', 'now', 'in', no, no]);
	});
	it('ends a part without an end when the next one begins', () => {
		const open = days([], [part(), part({ id: 'in', kind: 'in', starts_at: '13:00' })]);
		expect(at('12:59', open)).toEqual(['out', 'now', no, 'in', no]);
		expect(at('13:00', open)).toEqual(['in', 'now', no, no, no]);
	});
	it('has nothing when all is done, or there is nothing', () => {
		expect(at('10:00', days([task({ done_at: 'x' })]))).toEqual([no, no, no, no, no]);
		expect(at('10:00', [])).toEqual([no, no, no, no, no]);
	});
});

describe('dayAddresses', () => {
	it('takes the old home from the invite and the new one as the household wrote it', () => {
		const [old, home] = dayAddresses(
			{ newAddress: 'Provvägen 2, lgh 1102\n272 31 Exempelstad', parts: [part()] },
			'Provvägen 2'
		);
		expect(old).toMatchObject({ text: 'Exempelgatan 1, Exempelstad', floor: 3, lift: false });
		expect(home.text).toContain('lgh 1102');
		expect(new URL(home.mapUrl!).searchParams.get('query')).toBe(
			'Provvägen 2, lgh 1102, 272 31 Exempelstad'
		);
	});
	it('falls back on the ad, and says when nothing is written', () => {
		const [old, home] = dayAddresses({ newAddress: null, parts: [] }, 'Provvägen 2');
		expect(old).toMatchObject({ text: null, mapUrl: null });
		expect(home.text).toBe('Provvägen 2');
	});
});

describe('leftToPrepare', () => {
	it('asks for what is missing, and for nothing once it is there', () => {
		expect(leftToPrepare(state(), null)).toEqual(['handover', 'out', 'address']);
		// A start without a place asks for the place only, and the contact goes on the keys' task.
		const begun = state({
			tasks: [task({ kind: 'handover' })],
			parts: [part({ street: null })]
		});
		expect(leftToPrepare(begun, 'Provvägen 2')).toEqual(['handover', 'street', 'contact']);
		const done = state({
			tasks: [task({ kind: 'handover', at_time: '10:00' })],
			parts: [part()],
			contacts: [
				{
					id: 'c',
					name: 'Kim',
					phone: '+46700000000',
					email: null,
					role: null,
					about: { kind: 'handover', title: '', home_of: null }
				}
			]
		});
		expect(leftToPrepare(done, 'Provvägen 2')).toEqual([]);
	});
});

describe('ticks', () => {
	const at = '2027-02-01T09:00:00.000Z';
	it('sends the task and whether it is done, and never a door code', () => {
		const more = { done: true, at, codes: { old: '1234', new: '' } };
		const body = tickBody(ID, more);
		expect(Object.keys(body).sort()).toEqual(['at', 'done', 'task']);
		expect(JSON.stringify(body)).not.toContain('1234');
		// The server takes nothing else either.
		expect(parseTick(body)).toEqual(body);
		expect(parseTick({ ...body, code: '1234' })).toBeNull();
		expect(parseTick({ ...body, task: 'x' })).toBeNull();
	});
	it('shows what is not sent yet', () => {
		const tasks = [task(), task({ id: 'b', done_at: 'then' })];
		const shown = withTicks(tasks, { [ID]: { done: true, at }, b: { done: false, at } });
		expect(shown.map(({ done_at }) => done_at)).toEqual([at, null]);
		expect(withTicks(tasks, {})).toEqual(tasks);
	});
	it('does not believe a clock that is ahead', () => {
		const now = Date.parse(at);
		expect(tickedAt('2027-02-01T08:00:00.000Z', now)).toBe('2027-02-01T08:00:00.000Z');
		expect(tickedAt('2027-02-02T08:00:00.000Z', now)).toBe(at);
	});
	it('is kept with its last day, and nothing when there are none', () => {
		const ticks = { [ID]: { done: true, at } };
		expect(parseTicks(keepTicks(ticks, '2027-02-04'))).toEqual(ticks);
		expect(keepTicks({}, '2027-02-04')).toBeNull();
		expect(parseTicks('{broken')).toEqual({});
	});
});

describe('the door codes', () => {
	it('have a field that no form can send', () => {
		const markup = doorCode.slice(doorCode.indexOf('</script>'), doorCode.indexOf('<style>'));
		expect(markup).toContain('<input');
		expect(markup).not.toMatch(/\sname=|<form|\sform=/);
		expect(doorCode).not.toMatch(/fetch|enhance|sendBeacon/);
	});
	it('are not in the copy of the page', () => {
		const own = { codes: { old: '1234', new: '5678' }, looked: ['attic'] };
		const text = keepDayCopy({ ...copy(), codes: own.codes, own } as DayCopy, 1);
		expect(text).not.toMatch(/1234|5678/);
		expect(parseDayOwn(keepDayOwn(own, '2027-02-04'))).toEqual(own);
	});
	it('leave nothing behind when they are emptied', () => {
		expect(keepDayOwn({ codes: { old: '', new: '' }, looked: [] }, '2027-02-04')).toBeNull();
		expect(parseDayOwn('nonsense')).toEqual({ codes: { old: '', new: '' }, looked: [] });
	});
});

function storage(items: Record<string, string>) {
	const map = new Map(Object.entries(items));
	return {
		get length() {
			return map.size;
		},
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		removeItem: (key: string) => void map.delete(key),
		keys: () => [...map.keys()]
	};
}

describe('what the phone keeps', () => {
	const key = dayCopyKey('a', 'home');
	it('opens the copy for its own address, and the newest from anywhere else', () => {
		const kept = storage({
			[key]: keepDayCopy(copy(), 5),
			[dayCopyKey('a', 'other')]: keepDayCopy(copy(), 3),
			unrelated: 'x'
		});
		expect(dayCopy(kept, 'home', DAY)?.at).toBe(5);
		expect(dayCopy(kept, null, DAY)?.at).toBe(5);
		expect(dayCopy(kept, 'third', DAY)).toBeNull();
	});
	it('leaves out an email shown in place of a name', () => {
		const kept = dayCopy(storage({ [key]: keepDayCopy(copy(), 5) }), 'home', DAY);
		expect(kept?.copy.members).toEqual({ a: 'Alex' });
	});
	it('is over three days after the last day of the move', () => {
		expect(keptThrough(state({ parts: [part({ kind: 'in', day: '2027-02-02' })] }))).toBe(
			'2027-02-05'
		);
		const kept = storage({ [key]: keepDayCopy(copy(), 5) });
		expect(dayCopy(kept, null, '2027-02-04')).not.toBeNull();
		expect(dayCopy(kept, null, '2027-02-05')).toBeNull();
	});
	it('removes an old move by itself, the copy at sign-in and everything at sign-out', () => {
		const until = '2027-02-04';
		const items = () => ({
			[key]: keepDayCopy(copy(), 5),
			[dayOwnKey('a', 'home')]: keepDayOwn({ codes: { old: '1234', new: '' }, looked: [] }, until)!,
			[dayTicksKey('a', 'home')]: keepTicks({ [ID]: { done: true, at: 'x' } }, until)!,
			unrelated: 'x'
		});
		const after = (...args: ['old' | 'signin' | 'all', string]) => {
			const store = storage(items());
			dropKeptDays(store, ...args);
			return store.keys().length;
		};
		expect(after('old', until)).toBe(4);
		expect(after('old', '2027-02-05')).toBe(1);
		expect(after('signin', until)).toBe(3);
		expect(after('all', until)).toBe(1);
	});
	it('knows its own address', () => {
		expect(dayAt('/listings/home/move/day')).toBe('home');
		expect(dayAt('/listings/home/move/boxes')).toBeNull();
	});
});

describe('who is here', () => {
	const PART = '00000000-0000-4000-8000-000000000002';
	const comer = (over: Partial<Comer> = {}): Comer => ({
		id: ID,
		name: 'Kim',
		stay: null,
		here_at: null,
		late_to: null,
		...over
	});
	const late = (time: string) => `kommer ${time}`;

	it('says when somebody comes, until they are there', () => {
		const one = comer({ late_to: '09:15:00', stay: { from: null, until: '11:00:00' } });
		const out = part({ ends_at: '12:00:00' });
		expect(comerSays(out, comer(), 'sv', late)).toBe('Kim');
		expect(comerSays(out, one, 'sv', late)).toBe('Kim (till 11:00, kommer 09:15)');
		expect(comerSays(out, { ...one, here_at: 'x' }, 'sv', late)).toBe('Kim (till 11:00)');
	});

	it('ticks the part that is on, and the next one before it begins', () => {
		const day = state({
			tasks: [task({ at_time: '08:30' })],
			parts: [
				part({ ends_at: '12:00' }),
				part({ id: 'in', kind: 'in', starts_at: '11:00', ends_at: '15:00' })
			]
		});
		const crew = (on: string, time: string) => {
			const days = dayEntries(day);
			return crewNow(days, nextUp(days, on, time), on, time).map((p) => p.id);
		};
		const at = (time: string) => crew(DAY, time);
		expect(at('08:35')).toEqual(['out']);
		expect(at('09:30')).toEqual(['out']);
		expect(at('11:30')).toEqual(['in', 'out']);
		expect(crew('2027-01-31', '20:00')).toEqual([]);
	});

	it('keeps a tick that is not sent, and sends only whose and for what', () => {
		const at = '2027-02-01T08:05:00.000Z';
		const key = hereKey(ID, PART);
		const parts = [part({ id: PART, coming: [comer()] }), part({ coming: [comer()] })];
		const [there, other] = withHere(parts, { [key]: { done: true, at } });
		expect(there.coming[0].here_at).toBe(at);
		expect(other.coming[0].here_at).toBeNull();
		const body = tickBody(key, { done: true, at });
		expect(parseTick(body)).toEqual({ helper: ID, part: PART, done: true, at });
		expect(parseTick({ ...body, task: ID })).toBeNull();
	});

	it('says who has been here earlier today, and whether friends see the van', () => {
		const kim = comer();
		const out = part({ id: 'out', street: null, coming: [{ ...kim, here_at: 'x' }] });
		const later = part({ id: 'in', kind: 'in', street: 'Exempelgatan 1', coming: [kim] });
		expect(hereEarlier([out, later], later, kim)).toBe(true);
		expect(hereEarlier([{ ...out, day: '2027-01-31' }, later], later, kim)).toBe(false);
		expect(vanSeen([out], DAY, true)).toBe('no_street');
		expect(vanSeen([out, later], DAY, true)).toBe('shown');
		expect(vanSeen([out, later], DAY, false)).toBe('hidden');
		expect(vanSeen([out, later], '2027-02-03', true)).toBe('nobody');
	});

	it('takes only links to Google Maps', () => {
		expect(mapsLink('Följ resan: https://maps.app.goo.gl/abc123.')).toBe(
			'https://maps.app.goo.gl/abc123'
		);
		expect(mapsLink('maps.app.goo.gl/abc123')).toBe('https://maps.app.goo.gl/abc123');
		expect(mapsLink('https://www.google.com/maps?q=55.5,14.3')).toBe(
			'https://www.google.com/maps?q=55.5,14.3'
		);
		for (const url of [
			'https://example.com/maps/x',
			'http://maps.app.goo.gl/x',
			'https://maps.app.goo.gl.example.com/x',
			'https://maps.app.goo.gl@example.com/x',
			'https://www.google.com/url?q=https://example.com',
			'https://example.com/?u=maps.app.goo.gl/x',
			'https://www.google.com/mapsx',
			'javascript:alert(1)',
			''
		])
			expect(mapsLink(url)).toBeNull();
	});
});
