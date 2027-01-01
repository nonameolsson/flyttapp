import type { Notice } from '#lib/alerts.ts';
import { movePlanPath, nearDate, taskTitle } from '#lib/move-plan.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Language, PendingTaskRecipient } from '#lib/supabase/database.types.ts';

/**
 * Telling a member that the other one has given them tasks of the moving plan
 * (spec 7.4, 7.19): always one notice, however many. Pure, so it can be tested.
 */

export type TaskItem = PendingTaskRecipient['items'][number];

/** How many tasks are named before the rest is only counted. */
const NAMED = 3;
/** How many the page marks; the address holds their ids. */
const MARKED = 10;

export function taskNotices(
	items: readonly TaskItem[],
	language: Language,
	me: string,
	today: string
): Notice[] {
	if (items.length === 0) return [];
	const locale = { locale: language };
	const titleOf = ({ task }: TaskItem) =>
		taskTitle(task, language, {
			me,
			names: task.home_of && task.home_name ? { [task.home_of]: task.home_name } : {}
		});
	const [first] = items;
	const name = first.other_name?.trim() || m.status_notice_other_member({}, locale);
	const shared = { tag: 'move-task-given', renotify: true, kind: 'task_given' as const };
	if (items.length === 1) {
		const { due_on, id } = first.task;
		const task = titleOf(first);
		return [
			{
				...shared,
				title: m.task_notice_title({ name }, locale),
				body: due_on
					? m.task_notice_body({ task, date: nearDate(due_on, today, language) }, locale)
					: task,
				// Flytten opens with the task marked.
				url: `${movePlanPath(first.listing_id)}?task=${id}`,
				listingId: null
			}
		];
	}
	const named = items.slice(0, NAMED).map(titleOf).join(', ');
	const more = items.length - NAMED;
	return [
		{
			...shared,
			title: m.task_notice_title_many({ name, count: items.length }, locale),
			body: more > 0 ? m.task_notice_body_more({ tasks: named, count: more }, locale) : named,
			url: `${movePlanPath(first.listing_id)}?task=${items
				.slice(0, MARKED)
				.map(({ task }) => task.id)
				.join(',')}`,
			listingId: null
		}
	];
}
