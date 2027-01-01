import { describe, expect, it } from 'vitest';
import type { ApplicationCheckRow, ApplicationItem } from '#lib/supabase/database.types.ts';
import { applicationReadiness, papersLeft, papersToFix, parseCheckForm } from './readiness.ts';

const A = 'member-a';
const B = 'member-b';
const TODAY = '2026-12-20';

function check(
	user_id: string,
	item: ApplicationItem,
	ready: boolean,
	ready_on: string | null = null
): ApplicationCheckRow {
	return {
		household_id: 'h',
		user_id,
		item,
		ready,
		ready_on,
		note: null,
		updated_by: null,
		updated_at: '2026-12-01T10:00:00Z'
	};
}

function states(result: ReturnType<typeof applicationReadiness>, member = 0) {
	return Object.fromEntries(result.members[member].items.map((i) => [i.item, i.state]));
}

describe('applicationReadiness', () => {
	const employed = { user_id: A, employer: 'Exempelbolaget AB', monthly_income: 30000 };

	it('counts the three usual items for an employed member, and ID only for the contract', () => {
		const result = applicationReadiness([A], [employed], [check(A, 'id', true)], TODAY);
		expect(result.members[0].items.find((i) => i.item === 'id')?.atContract).toBe(true);
		expect(states(result)).toEqual({
			id: 'ready',
			employment_certificate: 'missing',
			income_proof: 'missing',
			references: 'missing',
			credit_check: 'missing'
		});
		expect(result).toMatchObject({ done: 0, total: 3 });
	});

	it('leaves optional items out of the total', () => {
		const result = applicationReadiness(
			[A],
			[employed],
			[check(A, 'credit_check', true), check(A, 'previous_landlord', true)],
			TODAY
		);
		expect(states(result).credit_check).toBe('ready');
		expect(result).toMatchObject({ done: 0, total: 3 });
	});

	it('marks a certificate as stale after one month and proof of income after three', () => {
		const result = applicationReadiness(
			[A],
			[employed],
			[
				check(A, 'employment_certificate', true, '2026-11-19'),
				check(A, 'income_proof', true, '2026-09-20'),
				check(A, 'id', true, '2020-01-01')
			],
			TODAY
		);
		expect(states(result)).toMatchObject({
			employment_certificate: 'stale',
			income_proof: 'ready',
			id: 'ready'
		});
		expect(result.done).toBe(1);

		const month = check(A, 'employment_certificate', true, '2026-11-20');
		const old = check(A, 'income_proof', true, '2026-09-19');
		expect(states(applicationReadiness([A], [employed], [month, old], TODAY))).toMatchObject({
			employment_certificate: 'ready',
			income_proof: 'stale'
		});
	});

	it('handles month ends when working out staleness', () => {
		const result = applicationReadiness(
			[A],
			[employed],
			[check(A, 'income_proof', true, '2026-11-30')],
			'2027-02-28'
		);
		expect(states(result).income_proof).toBe('ready');
	});

	it('counts references as ready when the finance profile has them', () => {
		const result = applicationReadiness(
			[A],
			[{ ...employed, reference_info: 'Tidigare hyresvärd: Exempel Fastigheter' }],
			[],
			TODAY
		);
		const references = result.members[0].items.find((i) => i.item === 'references');
		expect(references).toMatchObject({ state: 'ready', derived: true });
	});

	it('counts the old current housing text as the reference too', () => {
		const result = applicationReadiness(
			[A],
			[{ ...employed, current_housing: 'Trea i Exempelstad' }],
			[],
			TODAY
		);
		expect(states(result).references).toBe('ready');
	});

	it('needs no certificate from a student, and no proof of an income that is none', () => {
		const result = applicationReadiness(
			[A, B],
			[
				{ user_id: A, employment_type: 'student', monthly_income: 0 },
				{ ...employed, user_id: B }
			],
			[],
			TODAY
		);
		expect(states(result, 0)).toMatchObject({
			employment_certificate: 'not_needed',
			income_proof: 'not_needed'
		});
		expect(result.members[0].total).toBe(1);
		expect(result).toMatchObject({ done: 0, total: 4 });
	});

	it('never says that a paper is not needed before it knows', () => {
		const result = applicationReadiness(
			[A, B],
			[{ user_id: B, employment_type: 'student' }],
			[],
			TODAY
		);
		expect(states(result, 0)).toMatchObject({
			employment_certificate: 'missing',
			income_proof: 'missing'
		});
		expect(states(result, 1)).toMatchObject({
			employment_certificate: 'not_needed',
			income_proof: 'missing'
		});
		expect(result).toMatchObject({ done: 0, total: 5 });
	});

	it('needs proof of income for a retired member with income, but no certificate', () => {
		const result = applicationReadiness(
			[A],
			[{ user_id: A, employment_type: 'retired', monthly_income: 18000 }],
			[],
			TODAY
		);
		expect(states(result)).toMatchObject({
			employment_certificate: 'not_needed',
			income_proof: 'missing'
		});
	});

	it('counts a ticked item as ready even when it would not be needed', () => {
		const result = applicationReadiness(
			[A],
			[{ user_id: A, employment_type: 'student', monthly_income: 0 }],
			[check(A, 'income_proof', true)],
			TODAY
		);
		expect(states(result).income_proof).toBe('ready');
		expect(result.members[0]).toMatchObject({ done: 1, total: 2 });
	});
});

describe('papersLeft', () => {
	const employed = (user_id: string) => ({
		user_id,
		employer: 'Exempelbolaget AB',
		monthly_income: 30000
	});

	it('says who has papers left and how many have become too old', () => {
		const old = check(A, 'employment_certificate', true, '2026-10-01');
		const result = papersLeft(
			applicationReadiness(
				[A, B],
				[employed(A), employed(B)],
				[old, check(A, 'references', true)],
				TODAY
			)
		);
		expect(result).toEqual({
			done: 1,
			total: 6,
			stale: 1,
			left: [
				{ userId: A, count: 2 },
				{ userId: B, count: 3 }
			]
		});
	});

	it('leaves out a member who is done', () => {
		const all = (['employment_certificate', 'income_proof', 'references'] as const).map((item) =>
			check(A, item, true, TODAY)
		);
		expect(papersLeft(applicationReadiness([A], [employed(A)], all, TODAY)).left).toEqual([]);
	});
});

describe('parseCheckForm', () => {
	function form(values: Record<string, string>): FormData {
		const data = new FormData();
		for (const [key, value] of Object.entries(values)) data.append(key, value);
		return data;
	}

	it('reads a ticked item with a date and a note', () => {
		expect(
			parseCheckForm(
				form({ member: A, item: 'id', ready: 'on', ready_on: '2026-11-02', note: ' Pass ' })
			)
		).toEqual({
			ok: true,
			value: { user_id: A, item: 'id', ready: true, ready_on: '2026-11-02', note: 'Pass' }
		});
	});

	it('reads an unticked item without date or note', () => {
		expect(parseCheckForm(form({ member: A, item: 'references' }))).toEqual({
			ok: true,
			value: { user_id: A, item: 'references', ready: false, ready_on: null, note: null }
		});
	});

	it('refuses unknown items, bad dates, long notes and personal identity numbers', () => {
		expect(parseCheckForm(form({ member: A, item: 'payslip' }))).toEqual({
			ok: false,
			problem: 'invalid'
		});
		expect(parseCheckForm(form({ member: A, item: 'id', ready_on: '2.11.2026' }))).toEqual({
			ok: false,
			problem: 'date'
		});
		expect(parseCheckForm(form({ member: A, item: 'id', note: 'x'.repeat(701) }))).toEqual({
			ok: false,
			problem: 'too_long'
		});
		expect(parseCheckForm(form({ member: A, item: 'id', note: 'Mitt 900101-1234' }))).toEqual({
			ok: false,
			problem: 'personnummer'
		});
	});
});

describe('papersToFix', () => {
	const employed = { user_id: A, employer: 'Exempelbolaget AB', monthly_income: 30000 };

	it('names what is missing or too old, paper by paper, with whose it is', () => {
		const readiness = applicationReadiness(
			[A, B],
			[employed, { ...employed, user_id: B, reference_info: 'Exempel Fastigheter' }],
			[
				check(A, 'employment_certificate', true, '2026-11-01'),
				check(A, 'income_proof', true, '2026-12-01'),
				check(B, 'employment_certificate', true, '2026-12-10')
			],
			TODAY
		);
		expect(papersToFix(readiness)).toEqual([
			{ userId: A, item: 'employment_certificate', state: 'stale' },
			{ userId: B, item: 'income_proof', state: 'missing' },
			{ userId: A, item: 'references', state: 'missing' }
		]);
	});

	it('leaves out ID, the credit check and what a member does not need', () => {
		const readiness = applicationReadiness(
			[A],
			[
				{
					user_id: A,
					employment_type: 'student',
					monthly_income: 0,
					reference_info: 'Exempel Fastigheter'
				}
			],
			[],
			TODAY
		);
		expect(papersToFix(readiness)).toEqual([]);
	});
});
