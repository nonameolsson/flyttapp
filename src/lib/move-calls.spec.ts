import { describe, expect, it } from 'vitest';
import {
	asksWhoToCall,
	callNoteLine,
	contactsOf,
	isFollowUp,
	isFollowUpDay,
	isResting,
	parseMoveContactForm,
	toCall
} from './move-calls.ts';

const today = '2027-01-04';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

describe('waiting for an answer', () => {
	const waiting = (follow_up_on: string) => ({ call_result: 'waiting' as const, follow_up_on });

	it('rests until the day, and asks for something from it', () => {
		expect(isResting(waiting('2027-01-05'), today)).toBe(true);
		expect(isFollowUp(waiting('2027-01-05'), today)).toBe(false);
		expect(isResting(waiting(today), today)).toBe(false);
		expect(isFollowUp(waiting(today), today)).toBe(true);
		expect(isFollowUp(waiting('2027-01-01'), today)).toBe(true);
	});

	it('does not rest after a call without an answer', () => {
		expect(isResting({ call_result: 'no_answer', follow_up_on: null }, today)).toBe(false);
	});

	it('takes a day from tomorrow to a year ahead', () => {
		expect(isFollowUpDay('2027-01-05', today)).toBe(true);
		expect(isFollowUpDay(today, today)).toBe(false);
		expect(isFollowUpDay('0002-01-05', today)).toBe(false);
		expect(isFollowUpDay('2029-01-05', today)).toBe(false);
		expect(isFollowUpDay('', today)).toBe(false);
	});
});

describe('toCall', () => {
	const task = (id: string, over = {}) => ({
		id,
		contact_id: 'c' as string | null,
		due_on: null as string | null,
		done_at: null as string | null,
		call_result: null as 'waiting' | 'no_answer' | null,
		follow_up_on: null as string | null,
		...over
	});

	it('has those to follow up first and those who will answer last', () => {
		const list = [
			task('rests', { call_result: 'waiting', follow_up_on: '2027-01-09' }),
			task('undated'),
			task('soon', { due_on: '2027-01-06' }),
			task('again', { call_result: 'waiting', follow_up_on: today }),
			task('done', { done_at: '2027-01-02T10:00:00Z' }),
			task('no one', { contact_id: null })
		];
		expect(toCall(list, today).map(({ id }) => id)).toEqual(['again', 'soon', 'undated', 'rests']);
	});
});

describe('contacts', () => {
	it('are listed once each, by name', () => {
		const a = { id: 'a', name: 'Öbo Flytt', phone: '0812345678', email: null, role: null };
		const b = { id: 'b', name: 'Anna', phone: null, email: 'anna@example.com', role: null };
		expect(contactsOf([{ contact: a }, { contact: null }, { contact: b }, { contact: a }])).toEqual(
			[b, a]
		);
	});

	it('are asked for only where someone is called, while the numbers are kept', () => {
		expect(asksWhoToCall('movers', '2027-02-01', today)).toBe(true);
		expect(asksWhoToCall('packing', '2027-02-01', today)).toBe(false);
		expect(asksWhoToCall('keys', '2026-10-06', today)).toBe(true);
		expect(asksWhoToCall('keys', '2026-10-05', today)).toBe(false);
	});

	it('need a name and a way to reach them', () => {
		expect(parseMoveContactForm(form({ name: '', phone: '' }))).toEqual({
			ok: false,
			errors: { name: 'required', phone: 'missing' }
		});
		expect(parseMoveContactForm(form({ name: 'Flytt AB', phone: '08-123 456 78' }))).toEqual({
			ok: true,
			value: { name: 'Flytt AB', phone: '0812345678', email: null, role: null }
		});
		expect(
			parseMoveContactForm(form({ name: 'Flytt AB', email: 'hej@example.com', role: 'flytt' })).ok
		).toBe(true);
		expect(parseMoveContactForm(form({ name: 'A', phone: '12', email: 'x' }))).toEqual({
			ok: false,
			errors: { phone: 'invalid', email: 'invalid' }
		});
		expect(parseMoveContactForm(form({ name: '900101-1234', phone: '0701234567' }))).toEqual({
			ok: false,
			errors: { name: 'personnummer' }
		});
	});
});

it('signs a note from a call on one line', () => {
	expect(callNoteLine('Alex', '4 januari', ' Tid den 20:e.\n Ring igen ')).toBe(
		'Alex 4 januari: Tid den 20:e. Ring igen'
	);
});
