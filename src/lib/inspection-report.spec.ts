import { describe, expect, it } from 'vitest';
import type { InspectionState } from '#lib/inspection.ts';
import { buildReport, reportEmail, reportMailto, reportPhotoIds } from './inspection-report.ts';

const room = (
	id: string,
	position: number,
	over: Partial<InspectionState['rooms'][number]> = {}
): InspectionState['rooms'][number] => ({
	id,
	kind: 'hall',
	number: null,
	name: null,
	position,
	condition: null,
	note: null,
	updated_by: null,
	updated_at: '2026-12-23T10:00:00Z',
	...over
});

const photo = (id: string, room_id: string | null, fault_id: string | null = null) => ({
	id,
	room_id,
	fault_id,
	taken_at: '2026-12-23T13:05:00Z',
	uploaded_by: null
});

const inspection: InspectionState = {
	details: {
		inspected_on: '2026-12-23',
		electricity: '12 345',
		water: null,
		heating: '',
		keys: 0,
		tags: null
	},
	rooms: [
		room('kitchen', 1, { kind: 'kitchen', condition: 'faults', note: 'Repa på bänken' }),
		room('hall', 0, { condition: 'good' }),
		room('shed', 2, { kind: 'other', name: 'Förrådet' })
	],
	faults: [
		{
			id: 'f',
			room_id: 'kitchen',
			body: 'Kranen droppar',
			found_on: '2026-12-30',
			created_by: null,
			created_at: '2026-12-30T08:00:00Z'
		}
	],
	photos: [photo('a', 'kitchen'), photo('b', null), photo('c', null, 'f'), photo('d', 'hall')]
};

const report = (locale: 'sv' | 'en', tenants = ['Alex', 'Sam']) =>
	buildReport({
		inspection,
		home: 'Exempelgatan 4',
		tenants,
		locale,
		timeZone: 'Europe/Stockholm',
		now: new Date('2026-12-31T23:30:00Z')
	});

describe('buildReport', () => {
	it('lists the rooms in their order with condition and note', () => {
		const doc = report('sv');
		expect(doc.rooms.map((section) => [section.heading, section.status, section.text])).toEqual([
			['Hall', 'Bra', null],
			['Kök', 'Har fel', 'Repa på bänken'],
			['Förrådet', 'Inte genomgånget', null]
		]);
		expect(doc.facts.map((fact) => fact.value)).toEqual(['23 december 2026', '2 av 3', '1']);
		expect(doc.tenants).toBe('Hyresgäster: Alex och Sam');
		// The day it was made is the member's, not the server's.
		expect(doc.made).toBe('Skapad 1 januari 2027 med Flyttapp');
	});

	it('is written in the language asked for, keeping what the members wrote', () => {
		const doc = report('en', []);
		expect(doc.title).toBe('Move-in inspection');
		expect(doc.rooms.map((section) => section.heading)).toEqual(['Hall', 'Kitchen', 'Förrådet']);
		expect(doc.faults[0].heading).toBe('Found 30 December 2026 · Kitchen');
		expect(doc.tenants).toBeNull();
	});

	it('keeps only the meters and keys that were filled in', () => {
		expect(report('sv').meters.map(({ label, value }) => [label, value])).toEqual([
			['Elmätaren', '12 345'],
			['Antal nycklar', '0']
		]);
	});

	it('numbers each photo once, in the order of the report', () => {
		const doc = report('sv');
		expect(reportPhotoIds(doc)).toEqual(['d', 'a', 'c', 'b']);
		expect(doc.rooms[1].photos[0].caption).toBe('Bild 2 · 23 dec. 2026 14:05 · Kök');
		expect(doc.faults[0].photos[0].caption).toMatch(/^Bild 3 .* · Kök$/);
		expect(doc.other[0].caption).toBe('Bild 4 · 23 dec. 2026 14:05');
	});
});

describe('reportEmail', () => {
	const email = reportEmail({
		home: 'Exempelgatan 4',
		inspectedOn: '2026-12-23',
		tenants: ['Alex', 'Sam'],
		locale: 'en'
	});

	it('names the home and the day, and is signed by the tenants', () => {
		expect(email.subject).toBe('Move-in inspection, Exempelgatan 4');
		expect(email.body).toContain('of Exempelgatan 4, made on 23 December 2026');
		expect(email.body.endsWith('Kind regards\nAlex and Sam')).toBe(true);
	});

	it('makes a mail link with nothing in the address field', () => {
		const link = reportMailto({ subject: 'A & B', body: 'one\ntwo' });
		expect(link).toBe('mailto:?subject=A%20%26%20B&body=one%0Atwo');
	});
});
