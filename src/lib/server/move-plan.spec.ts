import { describe, expect, it } from 'vitest';
import { currentMove, moveTab, planSlip, type SignedHome } from './move-plan.ts';

type Plan = NonNullable<SignedHome['plan']>;

const task = (over: Partial<Plan['tasks'][number]> = {}): Plan['tasks'][number] => ({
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

const plan = (over: Partial<Plan> = {}): Plan => ({
	id: 'plan',
	move_in_on: '2027-02-01',
	created_at: '2026-12-21T10:00:00Z',
	tasks: [task()],
	...over
});

const home = (id: string, over: Partial<SignedHome> = {}): SignedHome => ({
	id,
	title: `Hem ${id}`,
	address: null,
	type: 'apartment',
	available_from: null,
	signed_on: '2026-12-20',
	plan: null,
	...over
});

const today = '2026-12-22';

describe('currentMove', () => {
	it('is the signed home, with or without a plan', () => {
		expect(currentMove([], today)).toBeNull();
		expect(currentMove([home('a')], today)?.id).toBe('a');
		expect(currentMove([home('a', { plan: plan() })], today)?.id).toBe('a');
	});

	it('is the home signed last when there are two', () => {
		const old = home('old', { signed_on: '2026-11-01', plan: plan({ created_at: '2026-11-02' }) });
		expect(currentMove([old, home('new')], today)?.id).toBe('new');
		const planned = home('planned', { signed_on: '2026-12-01', plan: plan() });
		expect(currentMove([home('left', { signed_on: '2026-11-15' }), planned], today)?.id).toBe(
			'planned'
		);
	});

	it('stays for 90 days after the move', () => {
		const moved = (move_in_on: string) =>
			home('a', { plan: plan({ move_in_on, tasks: [task({ done_at: '2026-10-01' })] }) });
		expect(currentMove([moved('2026-09-23')], today)).not.toBeNull();
		expect(currentMove([moved('2026-09-22')], today)).toBeNull();
	});

	it('stays longer while the plan has something ahead, such as the old keys', () => {
		const keys = task({ kind: 'keys', due_on: '2027-01-01' });
		expect(
			currentMove([home('a', { plan: plan({ move_in_on: '2026-09-01', tasks: [keys] }) })], today)
		).not.toBeNull();
	});

	it('goes by the ad when no plan says when they move', () => {
		const signed_on = '2026-06-01';
		expect(currentMove([home('a', { signed_on })], today)).toBeNull();
		expect(currentMove([home('a', { signed_on, available_from: '2027-01-01' })], today)?.id).toBe(
			'a'
		);
	});
});

describe('moveTab', () => {
	it('counts what the member has to do today and is late with', () => {
		const tasks = [
			task({ due_on: today }),
			task({ due_on: today, assignee_id: 'me' }),
			task({ due_on: today, assignee_id: 'other' }),
			task({ due_on: today, done_at: '2026-12-22T08:00:00Z' }),
			task({ due_on: '2026-12-20' }),
			task({ due_on: '2026-12-20', assignee_id: 'other' }),
			// As soon as they can, not late.
			task({ due_on: '2026-12-21', due_changed: false })
		];
		const planned = home('a', { plan: plan({ move_in_on: '2027-01-25', tasks }) });
		expect(moveTab(planned, 'me', today)).toEqual({
			id: 'a',
			due: 2,
			late: 1
		});
		expect(moveTab(home('a'), 'me', today)).toEqual({ id: 'a', due: 0, late: 0 });
		expect(moveTab(null, 'me', today)).toBeNull();
	});
});

describe('planSlip', () => {
	const next = (...move_task: Plan['tasks']) =>
		planSlip({ move_in_on: '2027-02-01', move_task }, home('a'), {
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
