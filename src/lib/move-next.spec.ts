import { describe, expect, it } from 'vitest';
import { planSlip, type Home, type SlipTask } from './move-next.ts';

const task = (over: Partial<SlipTask> = {}): SlipTask => ({
	id: 't',
	kind: 'movers',
	title: null,
	due_on: '2027-01-05',
	due_changed: true,
	assignee_id: null,
	home_of: null,
	done_at: null,
	...over
});

const home: Home = { id: 'a', title: 'Hem a', address: null, type: 'apartment' };
const today = '2026-12-22';

describe('planSlip', () => {
	const next = (...move_task: SlipTask[]) =>
		planSlip({ move_in_on: '2027-02-01', move_task }, home, {
			today,
			language: 'sv',
			reader: { me: 'me', names: { me: 'Alex', other: 'Sam' } }
		});

	it('says how far the plan has come and what is next', () => {
		expect(next(task())).toMatchObject({
			kind: 'plan',
			done: 0,
			total: 1,
			next: { id: 't', title: 'Boka flyttfirma eller hyrbil', due_on: '2027-01-05', late: false }
		});
		expect(next(task({ due_on: '2026-12-01' })).next?.late).toBe(true);
	});

	it('says whose task is next, and prefers the reader’s own and shared ones', () => {
		const theirs = task({ id: 'theirs', assignee_id: 'other', due_on: '2026-12-23' });
		expect(next(theirs)).toMatchObject({ next: { who: { you: false, name: 'Sam' } } });
		expect(next(theirs, task({ assignee_id: 'me' }))).toMatchObject({
			next: { due_on: '2027-01-05', who: { you: true } }
		});
		expect(next(theirs, task())).toMatchObject({ next: { who: null, asap: false } });
	});
});
