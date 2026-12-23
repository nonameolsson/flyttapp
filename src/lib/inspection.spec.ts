import { describe, expect, it } from 'vitest';
import {
	detailValue,
	dropKeptInspections,
	hasKeptInspection,
	keepInspection,
	keptInspectionKey,
	lastLook,
	mentionsDoorCode,
	nextPosition,
	nothingPending,
	parseInspectionChange,
	parseKeptInspection,
	parsePhotoTarget,
	parseTakenAt,
	photoItem,
	progress,
	shownFaults,
	shownRooms,
	shortText,
	startingRooms,
	type InspectionRoom
} from './inspection.ts';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

const room = (over: Partial<InspectionRoom> = {}): InspectionRoom => ({
	id,
	kind: 'hall',
	number: null,
	name: null,
	position: 0,
	condition: null,
	note: null,
	updated_by: 'alex',
	updated_at: '2027-03-01T10:00:00Z',
	...over
});

describe('startingRooms', () => {
	const kinds = (count: number | null) => {
		let n = 0;
		return startingRooms(count, () => String(n++)).map((r) => `${r.kind}${r.number ?? ''}`);
	};

	it('counts a Swedish "3 rum" as a living room and two bedrooms', () => {
		expect(kinds(3)).toEqual([
			'hall',
			'kitchen',
			'bathroom',
			'living_room',
			'bedroom1',
			'bedroom2'
		]);
	});

	it('gives one room no bedroom, half rooms rounded down, and an unknown size one', () => {
		expect(kinds(1)).toEqual(['hall', 'kitchen', 'bathroom', 'living_room']);
		expect(kinds(2.5)).toEqual(['hall', 'kitchen', 'bathroom', 'living_room', 'bedroom']);
		expect(kinds(null)).toEqual(['hall', 'kitchen', 'bathroom', 'living_room', 'bedroom']);
		expect(kinds(20)).toHaveLength(10);
	});
});

describe('parseInspectionChange', () => {
	it('keeps only what a change carries, and empties to null', () => {
		expect(parseInspectionChange({ type: 'room', id, note: '  ', was: ' old ' })).toEqual({
			ok: true,
			change: { type: 'room', id, note: null, was: 'old' }
		});
		expect(parseInspectionChange({ type: 'details', keys: 3, water: ' 120 m3 ' })).toEqual({
			ok: true,
			change: { type: 'details', keys: 3, water: '120 m3' }
		});
	});

	it('refuses personal identity numbers wherever text is typed', () => {
		const number = '19811218-9876';
		const refused = { ok: false, problem: 'personnummer' };
		expect(parseInspectionChange({ type: 'room', id, note: number })).toEqual(refused);
		expect(parseInspectionChange({ type: 'details', electricity: number })).toEqual(refused);
		expect(
			parseInspectionChange({
				type: 'fault',
				id,
				room_id: null,
				body: number,
				found_on: '2027-03-02'
			})
		).toEqual(refused);
	});

	it('refuses what does not fit', () => {
		for (const change of [
			null,
			{ type: 'room', id: 'x' },
			{ type: 'room', id, condition: 'fine' },
			{ type: 'room', id, kind: 'other' },
			{ type: 'room', id, note: 'a'.repeat(1001) },
			{ type: 'details', keys: 100 },
			{ type: 'details', inspected_on: '2027-02-30' },
			{ type: 'fault', id, room_id: null, body: ' ', found_on: '2027-03-02' },
			{ type: 'fault', id, room_id: 'x', body: 'Repa', found_on: '2027-03-02' }
		])
			expect(parseInspectionChange(change), JSON.stringify(change)).toMatchObject({ ok: false });
	});
});

describe('shown rooms and faults', () => {
	it('lays unsaved changes over the saved rooms, added rooms in their place', () => {
		const pending = nothingPending();
		pending.rooms[id] = { condition: 'faults', note: 'Repa' };
		pending.rooms[other] = { kind: 'other', name: 'Förråd', position: 1 };
		expect(shownRooms([room()], pending)).toMatchObject([
			{ id, condition: 'faults', note: 'Repa', unsaved: true },
			{ id: other, name: 'Förråd', unsaved: true, updatedAt: null }
		]);
	});

	it('leaves out removed rooms, and changes to a room that is gone', () => {
		const pending = nothingPending();
		pending.rooms[id] = { remove: true };
		pending.rooms[other] = { note: 'Sent after the other removed it' };
		expect(shownRooms([room()], pending)).toEqual([]);
	});

	it('orders faults by the day they were found, the unsaved among them', () => {
		const pending = nothingPending();
		pending.faults[other] = { room_id: null, body: 'Tidigare', found_on: '2027-03-02' };
		const saved = {
			id,
			room_id: null,
			body: 'Senare',
			found_on: '2027-03-09',
			created_by: null,
			created_at: ''
		};
		expect(shownFaults([saved], pending).map((f) => f.body)).toEqual(['Tidigare', 'Senare']);
		pending.faults[id] = { remove: true };
		expect(shownFaults([saved], pending).map((f) => f.body)).toEqual(['Tidigare']);
	});

	it('counts what has been looked at, and places a new room last', () => {
		expect(progress([room({ condition: 'good' }), room({ condition: 'faults' }), room()])).toEqual({
			total: 3,
			checked: 2,
			faults: 1
		});
		expect(nextPosition([])).toBe(0);
		expect(nextPosition([{ position: 4 }, { position: 1 }])).toBe(5);
	});
});

describe('details, dates and warnings', () => {
	it('reads a typed count and reading', () => {
		expect(detailValue('keys', ' 3 ')).toEqual({ value: 3 });
		expect(detailValue('tags', '')).toEqual({ value: null });
		expect(detailValue('keys', 'tre')).toEqual({ problem: 'invalid' });
		expect(detailValue('electricity', '12345,6 kWh')).toEqual({ value: '12345,6 kWh' });
		expect(detailValue('inspected_on', '')).toEqual({ problem: 'invalid' });
	});

	it('suggests a last look after two weeks', () => {
		expect(lastLook('2027-03-01', '2027-03-15')).toEqual({ on: '2027-03-15', passed: false });
		expect(lastLook('2027-03-01', '2027-03-16')).toEqual({ on: '2027-03-15', passed: true });
	});

	it('notices a door code', () => {
		for (const text of ['Portkoden är 1234', 'dörrkod fungerar inte', 'kod: 4711', 'Door code 12'])
			expect(mentionsDoorCode(text), text).toBe(true);
		for (const text of ['Repa i golvet', 'Postkod saknas på lådan', 'barcode sticker on 3 shelves'])
			expect(mentionsDoorCode(text), text).toBe(false);
	});
});

describe('photos', () => {
	it('names what a photo shows, and reads it back', () => {
		expect(photoItem({ room_id: id, fault_id: null })).toBe(`room:${id}`);
		expect(photoItem({ room_id: null, fault_id: id })).toBe(`fault:${id}`);
		expect(photoItem({ room_id: null, fault_id: null })).toBeNull();
		expect(parsePhotoTarget(`room:${id}`)).toEqual({ room_id: id, fault_id: null });
		expect(parsePhotoTarget(`fault:${id}`)).toEqual({ room_id: null, fault_id: id });
		for (const raw of [null, 'room:x', 'damp'])
			expect(parsePhotoTarget(raw)).toEqual({ room_id: null, fault_id: null });
	});

	it('takes the time a phone says only when it is a time', () => {
		expect(parseTakenAt('2027-03-01T10:00:00Z')).toBe('2027-03-01T10:00:00.000Z');
		expect(parseTakenAt('yesterday')).toBeNull();
		expect(parseTakenAt('1970-01-01T00:00:00Z')).toBeNull();
		expect(parseTakenAt(null)).toBeNull();
	});
});

describe('kept on the device', () => {
	const now = 1_800_000_000_000;
	const pending = () => {
		const p = nothingPending();
		p.details.keys = '2';
		return p;
	};
	const store = (entries: Record<string, string>) => ({
		get length() {
			return Object.keys(entries).length;
		},
		key: (i: number) => Object.keys(entries)[i] ?? null,
		getItem: (key: string) => entries[key] ?? null,
		removeItem: (key: string) => void delete entries[key]
	});

	it('comes back for a month', () => {
		const raw = keepInspection(pending(), now);
		expect(parseKeptInspection(raw, now)).toEqual(pending());
		expect(parseKeptInspection(raw, now + 31 * 86_400_000)).toBeNull();
		expect(parseKeptInspection('not json', now)).toBeNull();
	});

	it('says whether something waits, and goes when the member signs out', () => {
		const entries = {
			[keptInspectionKey('alex', 'a')]: keepInspection(pending(), now),
			'flyttapp:viewing:alex:a': 'kept'
		};
		expect(hasKeptInspection(store(entries), 'alex', 'a', now)).toBe(true);
		expect(hasKeptInspection(store(entries), 'sam', 'a', now)).toBe(false);
		dropKeptInspections(store(entries), 'old', now);
		expect(Object.keys(entries)).toHaveLength(2);
		dropKeptInspections(store(entries), 'all', now);
		expect(Object.keys(entries)).toEqual(['flyttapp:viewing:alex:a']);
	});
});

describe('shortText', () => {
	it('keeps a short text and puts it on one line', () => {
		expect(shortText(' A scratch\n on the worktop ')).toBe('A scratch on the worktop');
	});
	it('cuts a long text without splitting an emoji', () => {
		expect(shortText('abc def ghi', 7)).toBe('abc def…');
		expect(shortText('ab🙂cd', 3)).toBe('ab🙂…');
	});
});
