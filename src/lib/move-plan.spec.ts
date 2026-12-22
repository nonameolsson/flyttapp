import { describe, expect, it } from 'vitest';
import {
	groupTasks,
	initialTasks,
	leaseEnd,
	moveReminderNotices,
	noticeAdvice,
	noticeDateProblem,
	parseMoveInForm,
	parsePlanForm,
	parseTaskForm,
	planState,
	rescheduledDates,
	suggestedDate
} from './move-plan.ts';
import type { MoveTaskKind } from './supabase/database.types.ts';

const TODAY = '2026-12-22';
const A = 'member-a';
const B = 'member-b';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

function task(
	id: string,
	due_on: string | null,
	over: { kind?: MoveTaskKind; done?: boolean } = {}
) {
	return {
		id,
		kind: over.kind ?? 'custom',
		due_on,
		done_at: over.done ? '2026-12-20T10:00:00Z' : null,
		due_changed: false,
		assignee_id: null,
		notice_months: null as number | null
	};
}

describe('leaseEnd', () => {
	it('ends at the first month-end at least the notice period later', () => {
		expect(leaseEnd('2026-12-21', 3)).toBe('2027-03-31');
		expect(leaseEnd('2026-12-01', 3)).toBe('2027-03-31');
		expect(leaseEnd('2026-11-30', 3)).toBe('2027-02-28');
	});
});

describe('noticeAdvice', () => {
	it('names the month whose notice ends the lease as the new home begins', () => {
		expect(noticeAdvice('2027-05-01', 3, TODAY)).toEqual({
			from: '2027-01-01',
			to: '2027-01-31',
			ends: '2027-04-30',
			late: false,
			overlap: 0
		});
	});

	it('covers the days until a move in the middle of a month', () => {
		expect(noticeAdvice('2027-05-15', 3, TODAY)).toMatchObject({
			to: '2027-02-28',
			ends: '2027-05-31',
			overlap: 17
		});
	});

	it('says how long the homes overlap when it is too late', () => {
		expect(noticeAdvice('2027-02-01', 3, TODAY)).toMatchObject({
			ends: '2027-03-31',
			late: true,
			overlap: 59
		});
	});

	it('gives the last day with the same end when it is too late, not today', () => {
		expect(noticeAdvice('2027-01-22', 3, TODAY)).toEqual({
			from: TODAY,
			to: '2026-12-31',
			ends: '2027-03-31',
			late: true,
			overlap: 69
		});
		expect(suggestedDate({ kind: 'notice', notice_months: 3 }, '2027-01-22', TODAY)).toBe(
			'2026-12-31'
		);
	});
});

describe('noticeDateProblem', () => {
	const on = (day: string, moveIn = '2027-05-01') => noticeDateProblem(day, moveIn, 3, TODAY);

	it('accepts the days that end the lease as the new home begins', () => {
		expect(on('2027-01-01')).toBeNull();
		expect(on('2027-01-31')).toBeNull();
	});

	it('says what a later or an earlier date leads to', () => {
		expect(on('2027-02-20')).toEqual({
			when: 'after',
			limit: '2027-01-31',
			ends: '2027-05-31',
			overlap: 31
		});
		expect(on('2026-12-30')).toMatchObject({
			when: 'before',
			limit: '2027-01-01',
			ends: '2027-03-31'
		});
	});

	it('counts from the end of this month when it is already late', () => {
		expect(on('2026-12-30', '2027-01-22')).toBeNull();
		expect(on('2026-12-20', '2027-01-22')).toBeNull();
		expect(on('2027-01-02', '2027-01-22')).toMatchObject({ when: 'after', limit: '2026-12-31' });
	});
});

describe('suggestedDate', () => {
	const on = (kind: MoveTaskKind, notice_months: number | null = null) =>
		suggestedDate({ kind, notice_months }, '2027-05-01', TODAY);

	it('counts from the move-in date, and the old home from its lease', () => {
		expect(on('movers')).toBe('2027-03-20');
		expect(on('electricity')).toBe('2027-03-27');
		expect(on('photos')).toBe('2027-05-01');
		expect(on('registration')).toBe('2027-05-08');
		expect(on('notice', 3)).toBe('2027-01-31');
		expect(on('cleaning', 3)).toBe('2027-04-29');
		expect(on('keys', 3)).toBe('2027-05-01');
	});

	it('has none for what only the members know', () => {
		expect(on('contract')).toBeNull();
		expect(on('custom')).toBeNull();
	});

	it('turns a date that has passed into today', () => {
		expect(suggestedDate({ kind: 'movers', notice_months: null }, '2027-01-10', TODAY)).toBe(TODAY);
	});
});

describe('initialTasks', () => {
	it('gives each rented home its own notice, cleaning and keys', () => {
		const tasks = initialTasks(
			{
				moveIn: '2027-05-01',
				contractOn: null,
				homes: [
					{ assignee_id: A, notice_months: 3 },
					{ assignee_id: B, notice_months: 1 }
				]
			},
			TODAY
		);
		expect(tasks.filter((t) => t.kind === 'notice')).toEqual([
			{ kind: 'notice', assignee_id: A, notice_months: 3, due_on: '2027-01-31' },
			{ kind: 'notice', assignee_id: B, notice_months: 1, due_on: '2027-03-31' }
		]);
		expect(tasks).toHaveLength(8 + 3 * 2);
	});

	it('leaves the old home out when nobody rents', () => {
		const kinds = initialTasks(
			{ moveIn: '2027-05-01', contractOn: '2026-12-28', homes: [] },
			TODAY
		).map((t) => t.kind);
		expect(kinds).not.toContain('notice');
		expect(kinds).not.toContain('keys');
		expect(kinds[0]).toBe('contract');
	});
});

describe('rescheduledDates', () => {
	it('moves open tasks, but not done ones or dates set by hand', () => {
		const tasks = [
			task('moves', '2027-03-20', { kind: 'movers' }),
			task('done', '2027-04-17', { kind: 'mail', done: true }),
			{ ...task('by-hand', '2027-04-01', { kind: 'broadband' }), due_changed: true },
			task('own', '2027-04-02')
		];
		expect(rescheduledDates(tasks, '2027-06-01', TODAY)).toEqual([
			{ id: 'moves', due_on: '2027-04-20' }
		]);
	});

	it('keeps the old home’s last days once notice is given', () => {
		const notice = { ...task('n', '2027-01-31', { kind: 'notice', done: true }), notice_months: 3 };
		const keys = { ...task('k', '2027-05-01', { kind: 'keys' }), notice_months: 3 };
		expect(rescheduledDates([notice, keys], '2027-06-01', TODAY)).toEqual([]);
		expect(rescheduledDates([{ ...notice, done_at: null }, keys], '2027-06-01', TODAY)).toEqual([
			{ id: 'n', due_on: '2027-02-28' },
			{ id: 'k', due_on: '2027-06-01' }
		]);
	});
});

describe('groupTasks', () => {
	it('sorts by date: late, undated, the coming week, later, done', () => {
		const groups = groupTasks(
			[
				task('later', '2026-12-29'),
				task('week', '2026-12-28'),
				task('today', TODAY),
				task('late', '2026-12-21'),
				task('undated', null),
				task('done', '2026-12-01', { done: true })
			],
			TODAY
		);
		expect(groups.map((g) => [g.group, g.tasks.map((t) => t.id)])).toEqual([
			['late', ['late']],
			['undated', ['undated']],
			['week', ['today', 'week']],
			['later', ['later']],
			['done', ['done']]
		]);
	});
});

describe('planState', () => {
	it('says what is next and what is late', () => {
		const state = planState(
			[task('a', '2027-01-10'), task('b', '2026-12-20'), task('c', null, { done: true })],
			'2027-02-01',
			TODAY
		);
		expect(state).toMatchObject({
			done: 1,
			total: 3,
			late: 1,
			next: { id: 'b', due_on: '2026-12-20' },
			over: false,
			active: true
		});
	});

	it('is over when all is done, or two weeks after the move', () => {
		expect(planState([task('a', null, { done: true })], '2027-02-01', TODAY)).toMatchObject({
			over: true,
			active: false
		});
		const open = [task('a', '2026-12-08')];
		expect(planState(open, '2026-12-09', TODAY).over).toBe(false);
		expect(planState(open, '2026-12-08', TODAY)).toMatchObject({ over: true, active: false });
	});

	it('stays while the old lease runs on, and an emptied plan is not finished', () => {
		expect(planState([task('keys', '2027-02-01')], '2026-12-01', TODAY)).toMatchObject({
			over: true,
			active: true
		});
		expect(planState([], '2027-02-01', TODAY).over).toBe(false);
	});
});

describe('parsePlanForm', () => {
	it('reads each member’s own home', () => {
		expect(
			parsePlanForm(
				form({
					move_in_on: '2027-05-01',
					[`rents-${A}`]: 'yes',
					[`notice-${A}`]: '3',
					[`rents-${B}`]: 'no',
					[`notice-${B}`]: '99'
				}),
				TODAY,
				[A, B]
			)
		).toEqual({
			ok: true,
			value: {
				moveIn: '2027-05-01',
				contractOn: null,
				homes: [{ assignee_id: A, notice_months: 3 }]
			}
		});
	});

	it('asks once for a home the members share, and gives it to both', () => {
		const result = parsePlanForm(
			form({
				move_in_on: '2027-05-01',
				same_home: 'on',
				[`rents-${A}`]: 'yes',
				[`notice-${A}`]: '2'
			}),
			TODAY,
			[A, B]
		);
		expect(result).toMatchObject({
			value: { homes: [{ assignee_id: null, notice_months: 2 }] }
		});
	});

	it('names what is missing', () => {
		expect(
			parsePlanForm(
				form({ contract_on: 'soon', [`rents-${A}`]: 'yes', [`notice-${A}`]: '0' }),
				TODAY,
				[A, B]
			)
		).toEqual({
			ok: false,
			errors: { move_in_on: 'required', contract_on: 'invalid', rents: [B], notice: [A] }
		});
	});
});

describe('parseMoveInForm', () => {
	it('takes a day from two months back to two years ahead', () => {
		expect(parseMoveInForm(form({ move_in_on: '2027-05-01' }), TODAY).ok).toBe(true);
		for (const day of ['2026-10-01', '2029-05-01', '2027-02-30']) {
			expect(parseMoveInForm(form({ move_in_on: day }), TODAY)).toEqual({
				ok: false,
				error: 'invalid'
			});
		}
	});
});

describe('parseTaskForm', () => {
	const current = { kind: 'movers', due_on: '2027-03-20', due_changed: false } as const;

	it('keeps the app’s own title in either language, and an unchanged date the app’s', () => {
		const values = { title: 'Boka flyttfirma eller hyrbil', due_on: '2027-03-20' };
		expect(parseTaskForm(form(values), [A], current)).toMatchObject({
			value: { title: null, due_changed: false, assignee_id: null }
		});
	});

	it('marks a changed date as set by hand', () => {
		expect(
			parseTaskForm(form({ title: 'Låna en skåpbil', due_on: '2027-03-25' }), [A], current)
		).toMatchObject({ value: { title: 'Låna en skåpbil', due_changed: true } });
	});

	it('turns down a personal identity number and an unknown member', () => {
		expect(
			parseTaskForm(form({ title: '', note: '19800101-1234', assignee_id: 'someone' }), [A], null)
		).toEqual({
			ok: false,
			errors: { title: 'required', note: 'personnummer', assignee: 'invalid' }
		});
	});
});

describe('moveReminderNotices', () => {
	const due = (id: string, kind: MoveTaskKind = 'movers') => ({
		id,
		kind,
		title: null,
		due_on: '2027-01-31',
		listing_id: 'home',
		lead_days: [7]
	});

	it('says one thing per task in the member’s language, and to check the contract', () => {
		const [notice] = moveReminderNotices([due('t', 'notice')], 'sv');
		expect(notice).toMatchObject({ kind: 'move', url: '/listings/home/move', tag: 'move-t' });
		expect(notice.body).toContain('31 januari 2027');
		expect(notice.body).toContain('Kontrollera');
	});

	it('gathers more than three into one', () => {
		const notices = moveReminderNotices(
			['a', 'b', 'c', 'd'].map((id) => due(id)),
			'en'
		);
		expect(notices).toHaveLength(1);
		expect(notices[0].title).toContain('4');
	});
});
