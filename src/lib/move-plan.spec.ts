import { describe, expect, it } from 'vitest';
import {
	doubleRent,
	firstFollowUp,
	genitive,
	groupTasks,
	initialTasks,
	isAsap,
	leaseEnd,
	groupOf,
	moveReminderNotices,
	noticeAdvice,
	noticeDateProblem,
	parseMoveInForm,
	parsePlanForm,
	parseTaskForm,
	nearDate,
	changedFields,
	openShares,
	planState,
	rescheduledDates,
	suggestedDate,
	taskTitle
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
		assignee_id: null as string | null,
		home_of: null as string | null,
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
					{ home_of: A, notice_months: 3 },
					{ home_of: B, notice_months: 1 }
				]
			},
			TODAY
		);
		expect(tasks.filter((t) => t.kind === 'notice')).toEqual([
			{ kind: 'notice', assignee_id: A, home_of: A, notice_months: 3, due_on: '2027-01-31' },
			{ kind: 'notice', assignee_id: B, home_of: B, notice_months: 1, due_on: '2027-03-31' }
		]);
		expect(tasks).toHaveLength(12 + 3 * 2);
	});

	it('sorts before anything is packed, six weeks before the move', () => {
		const due = (moveIn: string) =>
			initialTasks({ moveIn, contractOn: null, homes: [] }, TODAY).find((t) => t.kind === 'sorting')
				?.due_on;
		expect(due('2027-05-01')).toBe('2027-03-20');
		// Less time than that: today, and never late from the start.
		expect(due('2027-01-05')).toBe(TODAY);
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

	it('has the furniture plan printed a week before, only when there is one', () => {
		const input = { moveIn: '2027-05-01', contractOn: null, homes: [] };
		const printing = (furnishing: boolean) =>
			initialTasks(input, TODAY, { furnishing }).filter((t) => t.kind === 'furnishing');
		expect(printing(true)).toMatchObject([{ due_on: '2027-04-24', assignee_id: null }]);
		expect(printing(false)).toEqual([]);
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

describe('isAsap', () => {
	// Moving in on 10 January: movers would have been booked six weeks before.
	const movers = task('m', TODAY, { kind: 'movers' });
	const at = (today: string, moveIn = '2027-01-10') =>
		groupTasks([movers], moveIn, today).find((g) => g.tasks.length > 0)?.group;

	it('holds for a date that had passed when the plan was made', () => {
		expect(isAsap(movers, '2027-01-10')).toBe(true);
		expect(isAsap({ ...movers, due_changed: true }, '2027-01-10')).toBe(false);
		expect(isAsap(task('m', '2027-03-20', { kind: 'movers' }), '2027-05-01')).toBe(false);
		expect(isAsap(task('r', TODAY, { kind: 'registration' }), '2026-12-01')).toBe(false);
	});

	it('is not late the next day, only once they have moved in', () => {
		expect(at(TODAY)).toBe('week');
		expect(at('2026-12-23')).toBe('week');
		expect(at('2027-01-10')).toBe('week');
		expect(at('2027-01-11')).toBe('late');
	});

	it('is not moved when the move-in date changes and it is still short of time', () => {
		expect(rescheduledDates([movers], '2027-01-12', '2026-12-28')).toEqual([]);
		expect(rescheduledDates([movers], '2027-05-01', '2026-12-28')).toEqual([
			{ id: 'm', due_on: '2027-03-20' }
		]);
	});
});

describe('doubleRent', () => {
	const notice = { ...task('n', '2026-12-31', { kind: 'notice' }), notice_months: 3 };
	const keys = { ...task('k', '2027-04-01', { kind: 'keys' }), notice_months: 3 };
	const on = (...tasks: Parameters<typeof doubleRent>[0]) => doubleRent(tasks, '2027-01-22', TODAY);

	it('counts the days both homes are paid for', () => {
		const expected = [{ home_of: null, days: 69, ends: '2027-03-31' }];
		expect(on(notice, keys)).toEqual(expected);
		expect(on({ ...notice, done_at: '2026-12-22T10:00:00Z' }, keys)).toEqual(expected);
	});

	it('follows a notice date set by hand', () => {
		expect(on({ ...notice, due_on: '2027-01-10', due_changed: true })).toMatchObject([
			{ days: 99, ends: '2027-04-30' }
		]);
	});

	it('says nothing when the lease ends in time, or its end is not known', () => {
		expect(doubleRent([notice], '2027-05-01', TODAY)).toEqual([]);
		expect(on({ ...notice, done_at: '2026-12-22T10:00:00Z' })).toEqual([]);
	});
});

describe('groupTasks', () => {
	const shown = (tasks: ReturnType<typeof task>[], moveIn: string, today = TODAY) =>
		groupTasks(tasks, moveIn, today).map((g) => [g.key, g.tasks.map((t) => t.id), g.moveInAt]);

	it('sorts by date: late, the coming week, undated, month by month, done', () => {
		expect(
			shown(
				[
					task('later', '2026-12-29'),
					task('week', '2026-12-28'),
					task('today', TODAY),
					task('late', '2026-12-21'),
					task('undated', null),
					task('before', '2027-02-03'),
					task('on-the-day', '2027-02-10'),
					task('done', '2026-12-01', { done: true })
				],
				'2027-02-10'
			)
		).toEqual([
			['late', ['late'], null],
			['week', ['today', 'week'], null],
			['undated', ['undated'], null],
			['2026-12', ['later'], null],
			['2027-02', ['before', 'on-the-day'], 1],
			['done', ['done'], null]
		]);
	});

	it('has a place for the move-in day, also among no tasks, until it has passed', () => {
		const one = [task('a', '2027-03-01')];
		expect(shown(one, '2027-02-10')).toEqual([
			['2027-02', [], 0],
			['2027-03', ['a'], null]
		]);
		expect(shown(one, '2026-12-24')[0]).toEqual(['week', [], 0]);
		expect(shown(one, '2026-12-21')).toEqual([['2027-03', ['a'], null]]);
		expect(shown([], '2027-02-10')).toEqual([]);
		expect(shown([task('a', null, { done: true })], '2027-02-10')).toEqual([['done', ['a'], null]]);
	});
});

describe('nearDate', () => {
	it('has the weekday within a week and the year only when it is another', () => {
		expect(nearDate('2026-12-24', TODAY, 'sv')).toBe('torsdag 24 december');
		expect(nearDate('2026-12-30', TODAY, 'sv')).toBe('30 december');
		expect(nearDate('2026-12-20', TODAY, 'sv')).toBe('20 december');
		expect(nearDate('2027-01-20', TODAY, 'en')).toBe('20 January 2027');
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
			active: true
		});
	});

	it('puts the member’s own and shared tasks before the other’s', () => {
		const theirs = { ...task('theirs', '2026-12-24'), assignee_id: B };
		const both = task('both', '2027-01-10');
		expect(planState([theirs, both], '2027-02-01', TODAY, A).next?.id).toBe('both');
		expect(planState([theirs, both], '2027-02-01', TODAY).next?.id).toBe('theirs');
		expect(planState([theirs], '2027-02-01', TODAY, A).next?.id).toBe('theirs');
	});

	it('has all open tasks in order, with what is next first', () => {
		const theirs = { ...task('theirs', '2026-12-24'), assignee_id: B };
		const tasks = [
			task('undated', null),
			task('later', '2027-01-10'),
			theirs,
			task('sooner', '2027-01-02'),
			task('done', '2026-12-23', { done: true })
		];
		expect(planState(tasks, '2027-02-01', TODAY, A).order).toEqual([
			'sooner',
			'theirs',
			'later',
			'undated'
		]);
	});

	it('takes one without a date when no dated one is left', () => {
		const undated = task('undated', null);
		expect(planState([undated, task('a', '2027-01-10')], '2027-02-01', TODAY).next?.id).toBe('a');
		expect(planState([undated], '2027-02-01', TODAY).next).toEqual({ id: 'undated', due_on: null });
	});

	it('lets a task rest while it waits for an answer, and brings it back first', () => {
		const waiting = (id: string, due: string, follow_up_on: string) => ({
			...task(id, due),
			call_result: 'waiting' as const,
			follow_up_on
		});
		const late = task('late', '2026-12-20');
		const resting = waiting('resting', '2026-12-20', '2026-12-28');
		const state = planState([resting, late], '2027-02-01', TODAY);
		expect(state).toMatchObject({ late: 1, next: { id: 'late' }, restsUntil: null });
		expect(state.order).toEqual(['late', 'resting']);
		expect(groupOf(resting, '2027-02-01', TODAY)).toBe('waiting');

		const again = waiting('again', '2027-01-20', TODAY);
		expect(planState([late, again], '2027-02-01', TODAY).next?.id).toBe('again');
		expect(groupOf(again, '2027-02-01', TODAY)).toBe('week');

		expect(planState([resting], '2027-02-01', TODAY)).toMatchObject({
			next: null,
			restsUntil: '2026-12-28',
			done: 0,
			active: true
		});
	});

	it('puts a deposit without a date right after what is late', () => {
		const deposit = task('deposit', null, { kind: 'contract' });
		const ahead = task('ahead', '2026-12-23');
		const state = (...tasks: Parameters<typeof planState>[0][number][]) =>
			planState(tasks, '2027-02-01', TODAY).next?.id;
		expect(state(ahead, deposit)).toBe('deposit');
		expect(state(ahead, deposit, task('late', '2026-12-20'))).toBe('late');
		expect(state(ahead, task('deposit', '2027-01-20', { kind: 'contract' }))).toBe('ahead');
	});

	it('has nothing ahead when all is done, or half ticked two weeks after the move', () => {
		expect(planState([task('a', null, { done: true })], '2027-02-01', TODAY)).toMatchObject({
			active: false
		});
		const open = [task('a', '2026-12-08')];
		expect(planState(open, '2026-12-09', TODAY).active).toBe(true);
		expect(planState(open, '2026-12-08', TODAY)).toMatchObject({ active: false });
	});

	it('stays while the old lease runs on, and an emptied plan is not finished', () => {
		expect(planState([task('keys', '2027-02-01')], '2026-12-01', TODAY)).toMatchObject({
			active: true
		});
		expect(planState([], '2027-02-01', TODAY).order).toEqual([]);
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
				homes: [{ home_of: A, notice_months: 3 }]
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
			value: { homes: [{ home_of: null, notice_months: 2 }] }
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

	it('keeps the app’s own title, and an unchanged date the app’s', () => {
		const title = 'Boka flyttfirma eller hyrbil';
		const values = { title, app_title: title, due_on: '2027-03-20' };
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

describe('the time of a task', () => {
	const save = (values: Record<string, string>) =>
		parseTaskForm(form({ title: 'Bilen kommer', ...values }), [A], null);
	it('goes with its day, in hours and minutes', () => {
		expect(save({ due_on: '2027-02-01', at_time: '09:30' })).toMatchObject({
			value: { at_time: '09:30' }
		});
		expect(save({ due_on: '2027-02-01' })).toMatchObject({ value: { at_time: null } });
		expect(save({ at_time: '09:30' })).toMatchObject({ errors: { at_time: 'no_day' } });
		expect(save({ due_on: '2027-02-01', at_time: '25:00' })).toMatchObject({
			errors: { at_time: 'invalid' }
		});
	});
});

describe('taskTitle', () => {
	const reader = { me: A, names: { [A]: 'Alex', [B]: 'Sam' } };
	const of = (home_of: string | null, language: 'sv' | 'en' = 'sv') =>
		taskTitle({ kind: 'cleaning', title: null, home_of }, language, reader);

	it('says whose old home it is when the members leave different ones', () => {
		expect(of(A)).toBe('Städa och besikta din gamla bostad');
		expect(of(B)).toBe('Städa och besikta Sams gamla bostad');
		expect(of(B, 'en')).toBe("Clean and inspect Sam's old home");
		expect(of(null)).toBe('Städa och besikta gamla bostaden');
		expect(of('someone-who-left')).toBe('Städa och besikta gamla bostaden');
	});

	it('writes the genitive', () => {
		expect(genitive('Alex', 'sv')).toBe('Alex');
		expect(genitive('sam@example.com', 'sv')).toBe('sams');
		expect(genitive('Alex', 'en')).toBe("Alex's");
	});
});

describe('moveReminderNotices', () => {
	const due = (id: string, kind: MoveTaskKind = 'movers') => ({
		id,
		kind,
		title: null,
		due_on: '2027-01-31',
		home_of: null as string | null,
		home_name: null as string | null,
		listing_id: 'home',
		lead_days: [7]
	});

	it('says one thing per task in the member’s language, and to check the contract', () => {
		const [notice] = moveReminderNotices([due('t', 'notice')], 'sv', A);
		expect(notice).toMatchObject({ kind: 'move', url: '/listings/home/move', tag: 'move-t' });
		expect(notice.body).toContain('31 januari 2027');
		expect(notice.body).toContain('Kontrollera');
	});

	it('says who to get in touch with again', () => {
		const task = { ...due('t'), follow_up: true, contact: 'Flytt AB', lead_days: [0] };
		expect(moveReminderNotices([task], 'sv', A)[0].body).toContain('Flytt AB');
		expect(moveReminderNotices([{ ...task, contact: null }], 'en', A)[0].body).toBe(
			'Time to get in touch again.'
		);
	});

	it('says whose home a task is about', () => {
		const task = { ...due('t', 'cleaning'), home_of: B, home_name: 'Sam' };
		expect(moveReminderNotices([task], 'sv', A)[0].title).toContain('Sams gamla bostad');
		expect(moveReminderNotices([task], 'sv', B)[0].title).toContain('din gamla bostad');
	});

	it('gathers more than three into one', () => {
		const notices = moveReminderNotices(
			['a', 'b', 'c', 'd'].map((id) => due(id)),
			'en',
			A
		);
		expect(notices).toHaveLength(1);
		expect(notices[0].title).toContain('4');
	});
});

describe('the task about the last boxes', () => {
	const boxes = {
		id: 'b',
		kind: 'boxes' as const,
		title: null,
		home_of: null,
		home_name: null,
		listing_id: 'home',
		due_on: '2027-03-31',
		lead_days: [0]
	};

	it('says how many are left and opens the page to unpack them', () => {
		const [many] = moveReminderNotices([{ ...boxes, boxes_left: 3 }], 'sv', 'me');
		expect(many.title).toBe('Packa upp de sista lådorna');
		expect(many.body).toContain('3 lådor är kvar');
		expect(many.url).toBe('/listings/home/move/boxes?unpack');
		const [one] = moveReminderNotices([{ ...boxes, boxes_left: 1 }], 'en', 'me');
		expect(one.body).toContain('1 box is left');
	});
});

describe('firstFollowUp', () => {
	const task = { kind: 'movers' as const, due_on: '2027-01-20', due_changed: true };
	it('is a few days ahead, and before the task is due', () => {
		expect(firstFollowUp(task, '2027-03-01', '2027-01-04')).toBe('2027-01-07');
		expect(firstFollowUp(task, '2027-03-01', '2027-01-18')).toBe('2027-01-19');
		expect(firstFollowUp(task, '2027-03-01', '2027-01-19')).toBe('2027-01-20');
		expect(firstFollowUp(task, '2027-03-01', '2027-01-25')).toBe('2027-01-28');
		expect(firstFollowUp({ ...task, due_on: null }, '2027-03-01', '2027-01-04')).toBe('2027-01-07');
	});
});

describe('changedFields', () => {
	const value = {
		title: 'Ring Telia',
		due_on: '2027-01-08',
		due_changed: true,
		at_time: '09:00',
		assignee_id: null,
		note: null
	};
	it('leaves out what stands as it did when the form was opened', () => {
		const form = new FormData();
		const fields = {
			title: 'Ring Telia',
			due_on: '2027-01-08',
			at_time: '09:00',
			assignee_id: '',
			note: ''
		};
		for (const [name, now] of Object.entries(fields)) {
			form.set(name, now);
			form.set(`was_${name}`, name === 'title' ? 'Ring' : now);
		}
		expect(changedFields(form, value)).toEqual({ title: 'Ring Telia' });
		form.set('was_due_on', '');
		expect(changedFields(form, value)).toEqual({
			title: 'Ring Telia',
			due_on: '2027-01-08',
			due_changed: true
		});
	});
	it('keeps everything from a form that does not say', () => {
		expect(changedFields(new FormData(), value)).toEqual(value);
	});
});

describe('openShares', () => {
	const task = (assignee_id: string | null, done_at: string | null = null) => ({
		assignee_id,
		done_at
	});
	it('counts what is left, by who does it', () => {
		expect(
			openShares([task('me'), task('sam'), task('sam'), task(null), task('me', 'done')], 'me')
		).toEqual({ mine: 1, theirs: 2, both: 1 });
	});
	it('says nothing while nobody has one of their own', () => {
		expect(openShares([task(null), task('me', 'done')], 'me')).toBeNull();
		expect(openShares([], 'me')).toBeNull();
	});
});
