import { describe, expect, it } from 'vitest';
import { taskNotices, type TaskItem } from './task-notices.ts';

const TODAY = '2027-01-06';
const item = (task: Partial<TaskItem['task']>, name: string | null = 'Sam'): TaskItem => ({
	created_at: '2027-01-06T10:00:00Z',
	given_by: 'sam',
	other_name: name,
	listing_id: 'home',
	task: {
		id: 't1',
		kind: 'custom',
		title: 'Ring Telia',
		due_on: null,
		home_of: null,
		home_name: null,
		...task
	}
});

describe('taskNotices', () => {
	it('names the task and its day, and opens the plan at it', () => {
		expect(taskNotices([item({ due_on: '2027-01-08' })], 'sv', 'me', TODAY)).toEqual([
			expect.objectContaining({
				title: 'Sam gav dig en uppgift',
				body: 'Ring Telia, senast fredag 8 januari',
				url: '/listings/home/move?task=t1',
				kind: 'task_given',
				listingId: null
			})
		]);
		expect(taskNotices([item({})], 'en', 'me', TODAY)[0].body).toBe('Ring Telia');
	});

	it('words a starting task for the one who gets it', () => {
		const clean = { kind: 'cleaning' as const, title: null, home_of: 'sam', home_name: 'Sam' };
		expect(taskNotices([item(clean)], 'en', 'me', TODAY)[0].body).toContain("Sam's");
	});

	it('is one notice for several, naming three', () => {
		const many = ['a', 'b', 'c', 'd', 'e'].map((id) => item({ id, title: id }, null));
		const notices = taskNotices(many, 'sv', 'me', TODAY);
		expect(notices).toHaveLength(1);
		expect(notices[0].title).toMatch(/gav dig 5 uppgifter$/);
		expect(notices[0].body).toBe('a, b, c och 2 till');
		expect(notices[0].url).toBe('/listings/home/move?task=a,b,c,d,e');
	});

	it('is none without tasks', () => expect(taskNotices([], 'sv', 'me', TODAY)).toEqual([]));
});
