<script lang="ts">
	import { tick as afterUpdate } from 'svelte';
	import { onMount } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { hasPersonnummer } from '#lib/finance/finance.ts';
	import { hasKeptInspection } from '#lib/inspection.ts';
	import { hasKeptBoxes } from '#lib/moving-boxes.ts';
	import {
		asksWhoToCall,
		contactsOf,
		isFollowUp,
		isResting,
		toCall,
		type CallResult,
		type Contact,
		type ContactErrors
	} from '#lib/move-calls.ts';
	import type { CostsInShort } from '#lib/move-costs.ts';
	import { formatAmount } from '#lib/listings/labels.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import {
		doubleRent,
		firstFollowUp,
		genitive,
		groupOf,
		groupTasks,
		isAsap,
		nearDate,
		noticeAdvice,
		noticeDateProblem,
		openShares,
		planState,
		taskTitle,
		type MoveGroup,
		type TaskGroup,
		type TaskErrors
	} from '#lib/move-plan.ts';
	import {
		confirmed,
		kept,
		Optimistic,
		refocus,
		sameTap
	} from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { daysBetween, formatQueueDate, todayIn } from '#lib/queues.ts';
	import TickSlip from '#lib/move-plan/TickSlip.svelte';
	import type { MoveTaskRow } from '#lib/supabase/database.types.ts';
	import type { Furnishing } from '#lib/plan-print.ts';
	import { calledText } from './called.ts';
	import { doneText } from './done.ts';
	import ContactForm from './ContactForm.svelte';
	import PrintFurnishing from './PrintFurnishing.svelte';
	import QuickAdd from './QuickAdd.svelte';
	import TaskContact from './TaskContact.svelte';
	import TaskForm from './TaskForm.svelte';

	/**
	 * The household's moving plan (spec 7.19): on Flytten what is next, which
	 * unfolds to all of it, and on the page of another signed home all at once.
	 */
	type Task = Pick<
		MoveTaskRow,
		| 'id'
		| 'kind'
		| 'title'
		| 'due_on'
		| 'at_time'
		| 'due_changed'
		| 'assignee_id'
		| 'home_of'
		| 'notice_months'
		| 'note'
		| 'done_at'
		| 'done_by'
		| 'contact_id'
		| 'call_result'
		| 'called_at'
		| 'called_by'
		| 'follow_up_on'
	> & { contact: Contact | null };

	let {
		data,
		form,
		inTab = false,
		open = $bindable(false)
	}: {
		data: {
			listing: { id: string };
			plan: { move_in_on: string; tasks: Task[] };
			members: { id: string; display_name: string | null; email: string }[];
			userId: string;
			today: string;
			timeZone: string;
			signed: boolean;
			inspected: boolean;
			boxCount: number;
			/** Boxes that are not unpacked yet, when Flytten knows. */
			boxesLeft?: number;
			furnishing: Furnishing;
			/** What the move costs so far; null when it could not be read. */
			costs: CostsInShort | null;
		};
		/** What a form of the plan came back with. */
		form: Record<string, unknown> | null;
		/** It stands on Flytten, which has its own way to the boxes and says the day. */
		inTab?: boolean;
		/** All of the plan shows, not only what is next. */
		open?: boolean;
	} = $props();

	/** How many tasks Flytten shows before the rest is asked for. */
	const SHOWN = 4;
	const all = $derived(!inTab || open);
	const inspectionUrl = $derived(
		resolve('/(app)/listings/[id]/move/inspection', { id: data.listing.id })
	);
	/** Offered for a signed home, and kept for one already inspected. */
	const inspectable = $derived(data.signed || data.inspected);
	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id: data.listing.id }));
	const dayUrl = $derived(resolve('/(app)/listings/[id]/move/day', { id: data.listing.id }));
	const costsUrl = $derived(resolve('/(app)/listings/[id]/move/costs', { id: data.listing.id }));
	const listsUrl = $derived(resolve('/(app)/listings/[id]/move/lists', { id: data.listing.id }));
	const boxesLink = $derived(
		data.boxCount === 0
			? m.boxes_link()
			: data.boxCount === 1
				? m.boxes_link_count_one()
				: m.boxes_link_count({ count: data.boxCount })
	);
	const furnitureUrl = $derived(resolve('/(app)/listings/[id]/furniture', { id: data.listing.id }));
	/** What was written without a connection waits until the page is opened again. */
	let unsent = $state(false);
	let unsentBoxes = $state(false);
	onMount(() => {
		try {
			unsent = hasKeptInspection(localStorage, data.userId, data.listing.id);
			unsentBoxes = hasKeptBoxes(localStorage, data.userId, data.listing.id);
		} catch {
			// Storage off: nothing was kept.
		}
	});

	// The task that Flytten, a notice or "Show it" led to is marked, and a screen
	// reader starts there: it would otherwise look like all the others.
	let sought = $state<string[]>([]);
	afterNavigate(({ to }) => {
		const hash = to?.url.hash ?? '';
		// A notice about given tasks names them all.
		const given = to?.url.searchParams.get('task')?.split(',') ?? [];
		void seek(hash.startsWith('#task-') ? [hash.slice('#task-'.length)] : given);
	});
	async function seek(ids: string[]) {
		sought = ids.filter((id) => tasks.some((task) => task.id === id));
		if (ids.length === 0) return;
		if (sought.length === 0) {
			// An old notice: the other member has removed it since.
			notice = { text: m.move_sought_gone(), undo: null };
			return;
		}
		if (!sought.every((id) => document.getElementById(`task-${id}`))) {
			show('all');
			open = true;
			await afterUpdate();
		}
		const row = [...document.querySelectorAll<HTMLElement>('.task.sought')][0];
		row?.scrollIntoView({ block: 'center' });
		row?.focus({ preventScroll: true });
	}

	const me = $derived(data.userId);

	// Ticks and removals show at the tap and are saved in the background.
	const changes = new Optimistic<Task | null>();
	const tasks = $derived(
		data.plan.tasks.map((task) => changes.over(task.id, task)).filter((task) => task !== null)
	);
	/**
	 * The calls that were just changed, as they were: a task keeps its place until
	 * the list is made anew, and does not go from under the finger.
	 */
	const held = new SvelteMap<string, Call>();
	const placed = $derived(tasks.map((task) => ({ ...task, ...held.get(task.id) })));
	const now = (task: Task) => tasks.find(({ id }) => id === task.id) ?? task;
	const moveIn = $derived(data.plan.move_in_on);
	const progress = $derived(planState(placed, moveIn, data.today, me));
	/** What Flytten shows of it: the next few, as they come. */
	const next = $derived(progress.order.slice(0, SHOWN));
	/** A task just added and opened from there stands first, when it is not among them. */
	let pinned = $state<string | null>(null);
	const upNext = $derived(
		(pinned && !next.includes(pinned) ? [pinned, ...next] : next).flatMap(
			(id) => tasks.find((task) => task.id === id) ?? []
		)
	);

	const language = $derived(getLocale());
	/** The signed-in member first. */
	const members = $derived(
		[...data.members]
			.sort((a, b) => Number(b.id === me) - Number(a.id === me))
			.map((member) => {
				const name = member.display_name || member.email;
				return { id: member.id, name, label: member.id === me ? m.move_who_you() : name };
			})
	);

	const reader = $derived({
		me,
		names: Object.fromEntries(members.map(({ id, name }) => [id, name]))
	});
	const titleOf = (task: Task) => taskTitle(task, language, reader);

	/** Leaves out what only the other member does; offered once there is such a task. */
	let view = $state<'all' | 'mine' | 'call'>('all');
	const notMine = (task: Task) => task.assignee_id !== null && task.assignee_id !== me;
	const split = $derived(tasks.some(notMine));
	/** Who is left to call; offered once there is someone. */
	const calls = $derived(toCall(placed, data.today));
	const shownView = $derived(
		(view === 'mine' && !split) || (view === 'call' && calls.length === 0) ? 'all' : view
	);
	const views = $derived([
		{ key: 'all' as const, label: m.move_view_all() },
		...(split ? [{ key: 'mine' as const, label: m.move_view_mine() }] : []),
		...(calls.length > 0 ? [{ key: 'call' as const, label: m.move_view_call() }] : [])
	]);
	const groups = $derived<(Omit<TaskGroup<Task>, 'group'> & { group: MoveGroup | 'call' })[]>(
		shownView === 'call'
			? [{ key: 'call', group: 'call', month: null, tasks: calls, moveInAt: null }]
			: groupTasks(
					placed.filter((task) => !(shownView === 'mine' && notMine(task))),
					moveIn,
					data.today
				)
	);
	const contacts = $derived(contactsOf(tasks));
	/** "Left: you have 4, Sam has 6, 3 are shared": a fact, once someone has a task of their own. */
	const shares = $derived(members.length === 2 ? openShares(tasks, me) : null);

	/** The days both homes are paid for, one line per old home. */
	const rents = $derived(
		doubleRent(tasks, moveIn, data.today).map(({ home_of, days, ends }) => {
			const until = { ends: date(ends) };
			const name = home_of && reader.names[home_of];
			return {
				key: home_of ?? 'shared',
				days: days === 1 ? m.move_rent_one_day() : m.move_rent_days({ days }),
				text:
					home_of === me
						? m.move_rent_mine(until)
						: name
							? m.move_rent_theirs({ owner: genitive(name, language), ...until })
							: m.move_rent_shared(until)
			};
		})
	);

	/** What the move costs, in the one line that leads to its page. */
	const costsText = $derived.by(() => {
		if (!data.costs || (data.costs.total === 0 && !data.costs.done)) return m.costs_line_none();
		const amount = { amount: formatAmount(data.costs.total) };
		return data.costs.done
			? m.costs_line_done(amount)
			: data.costs.least
				? m.costs_line_least(amount)
				: m.costs_line(amount);
	});

	const date = (day: string) => formatQueueDate(day, language);

	/** When a task is to be done, with its time when it has one. */
	function dueText(task: Task): string {
		const day = dayText(task);
		const time = task.at_time?.slice(0, 5);
		return time && !task.done_at && !isResting(task, data.today) && !isFollowUp(task, data.today)
			? m.move_due_at({ day, time })
			: day;
	}

	/** Its day, said as near as it is. */
	function dayText(task: Task): string {
		const again = task.follow_up_on;
		if (again && !task.done_at && isResting(task, data.today))
			return m.move_due_waiting({ date: nearDate(again, data.today, language) });
		if (again && !task.done_at && isFollowUp(task, data.today))
			return again === data.today
				? m.move_due_follow_up()
				: m.move_due_follow_up_since({ date: nearDate(again, data.today, language) });
		if (!task.due_on) return m.move_due_none();
		const day = nearDate(task.due_on, data.today, language);
		if (task.done_at) return m.move_due({ date: day });
		if (groupOf(task, moveIn, data.today) === 'late') return m.move_tab_due_late({ date: day });
		if (isAsap(task, moveIn)) return m.move_due_asap();
		if (task.due_on === data.today) return m.move_tab_due_today();
		if (daysBetween(data.today, task.due_on) === 1) return m.move_tab_due_tomorrow();
		return m.move_due({ date: day });
	}
	/** The task's own day, beside the one to get in touch again. */
	function deadline(task: Task): { text: string; late: boolean } | null {
		if (!task.due_on || task.done_at || task.call_result !== 'waiting' || isAsap(task, moveIn))
			return null;
		const day = { date: nearDate(task.due_on, data.today, language) };
		const late = task.due_on < data.today;
		return { text: late ? m.move_tab_due_late(day) : m.move_due(day), late };
	}
	/** "1 december", for a date whose year is plain from the one beside it. */
	const shortDate = (day: string) =>
		new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${day}T12:00:00Z`));

	/** "Februari 2027" for later tasks, which come month by month. */
	function groupLabel({ group, month }: (typeof groups)[number]): string {
		if (group === 'call') return m.move_view_call();
		if (group === 'waiting') return m.move_group_waiting();
		if (group === 'late') return m.move_group_late();
		if (group === 'week') return m.move_group_week();
		if (group === 'undated') return m.move_group_undated();
		if (group === 'done' || !month) return m.move_group_done();
		const name = new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(`${month}-01T12:00:00Z`));
		return name[0].toUpperCase() + name.slice(1);
	}

	const hints: Partial<Record<Task['kind'], () => string>> = {
		electricity: () => m.move_hint_electricity(),
		sorting: () => m.move_hint_sorting(),
		packing: () => m.move_hint_packing(),
		mail: () => m.move_hint_mail(),
		furnishing: () => m.move_hint_furnishing(),
		prepare: () => m.move_hint_prepare(),
		handover: () => m.move_hint_handover(),
		photos: () => m.move_hint_photos(),
		keys: () => m.move_hint_keys(),
		boxes: () => m.move_hint_boxes()
	};

	function who(task: Task): string {
		if (!task.assignee_id) return m.move_who_both();
		return members.find((member) => member.id === task.assignee_id)?.label ?? m.member_unknown();
	}

	/** When to give notice, and what it is based on. */
	function noticeHint(months: number, moveIn: string): string {
		const advice = noticeAdvice(moveIn, months, data.today);
		const when = advice.late
			? m.move_hint_notice_late({
					to: date(advice.to),
					ends: date(advice.ends),
					days: advice.overlap
				})
			: m.move_hint_notice({
					from: shortDate(advice.from),
					to: date(advice.to),
					ends: date(advice.ends)
				});
		const basis =
			months === 1 ? m.move_hint_notice_check_one() : m.move_hint_notice_check({ months });
		return `${when} ${basis}`;
	}

	/** What a notice date outside those days leads to, or null when it is fine. */
	function noticeWarning(due: string, months: number, moveIn: string): string | null {
		const problem = noticeDateProblem(due, moveIn, months, data.today);
		if (!problem) return null;
		const ends = date(problem.ends);
		return problem.when === 'after'
			? m.move_notice_after({ to: date(problem.limit), ends, days: problem.overlap })
			: m.move_notice_before({ from: date(problem.limit), ends });
	}

	/** What was just done, for a screen reader: a ticked task moves to another group. */
	let announced = $state('');

	/** What was just done, in a slip at the bottom of the screen, with its undo. */
	let notice = $state<{ text: string; undo: Task | null; call?: Record<string, string> } | null>(
		null
	);

	type Call = Pick<Task, 'call_result' | 'called_at' | 'called_by' | 'follow_up_on'>;
	const callOf = ({ call_result, called_at, called_by, follow_up_on }: Task): Call => ({
		call_result,
		called_at,
		called_by,
		follow_up_on
	});
	/** The slip's undo of a call: the task with the call before it. */
	const undoOf = (task: Task, text: string) => ({
		text,
		undo: task,
		call: Object.fromEntries(Object.entries(callOf(task)).map(([name, v]) => [name, v ?? '']))
	});

	const noteField = (id: string) =>
		document.querySelector<HTMLTextAreaElement>(`form[data-keep="note-${id}"] textarea`);
	/** What was written during the call goes with what came of it, unless it has an error to fix. */
	function takeNote(id: string, formData: FormData): boolean {
		const text = noteField(id)?.value.trim();
		if (!text || hasPersonnummer(text)) return false;
		formData.set('call_note', text);
		return true;
	}
	function dropNote(id: string) {
		delete typed[`note-${id}`];
		const field = noteField(id);
		if (!field) return;
		field.value = '';
		const fold = field.closest('details');
		if (fold) fold.open = false;
	}

	/** What came of a call: done ticks the task, the rest shows on it. */
	function call(
		task: Task
	): (result: CallResult | null, day: string | null, sameCall?: boolean) => SubmitFunction {
		return (result, day, sameCall = false) => {
			if (result === 'done') return tick(task, true);
			return (input) => {
				if (!sameCall && sameTap()) return input.cancel();
				const noted = result !== null && !sameCall && takeNote(task.id, input.formData);
				const said =
					result === 'waiting'
						? m.move_call_said_waiting({ date: nearDate(day ?? '', data.today, language) })
						: result
							? m.move_call_said_no_answer()
							: m.move_call_said_none();
				const wasHeld = held.has(task.id);
				const answer = changes.submit({
					key: task.id,
					change: () => (t) =>
						t && {
							...t,
							call_result: result,
							follow_up_on: result === 'waiting' ? day : null,
							...(result && !sameCall ? { called_at: new Date().toISOString(), called_by: me } : {})
						},
					onstart: () => {
						savedId = null;
						// The task stays under the finger until the list is made anew.
						if (!wasHeld) held.set(task.id, callOf(task));
						// Among the next few it stays open, whichever comes first.
						if (!all || shownView === 'call') opened.add(task.id);
						// The slip is read out itself.
						announced = sameCall ? said : '';
						if (!sameCall) notice = undoOf(task, said);
					},
					onsaved: () => noted && dropNote(task.id),
					onfailed: () => {
						announced = '';
						if (!wasHeld) held.delete(task.id);
						if (notice?.undo?.id === task.id) notice = null;
					}
				})(input);
				return answer;
			};
		};
	}

	/** "Klart i går av Sam", in a household of two; '' when it is not known who. */
	const doneBy = (task: Task): string =>
		task.done_at && task.done_by && members.length > 1
			? doneText({
					day: todayIn(data.timeZone, new Date(task.done_at)),
					today: data.today,
					by: task.done_by === me ? null : (reader.names[task.done_by] ?? '')
				})
			: '';

	/** "Sam ringde i går, inget svar". */
	const called = (task: Task): string =>
		calledText({
			day: task.called_at && todayIn(data.timeZone, new Date(task.called_at)),
			today: data.today,
			caller:
				task.called_by === me ? null : ((task.called_by && reader.names[task.called_by]) ?? ''),
			noAnswer: task.call_result === 'no_answer' && !task.done_at,
			written: task.contact !== null && !task.contact.phone
		});

	/** `byCall`: it was settled in a call, which is logged as well. */
	function tick(task: Task, byCall = false): SubmitFunction {
		const done = !task.done_at;
		const title = titleOf(task);
		return (input) => {
			// The next task slides up under the finger.
			if (sameTap()) return input.cancel();
			const noted = byCall && takeNote(task.id, input.formData);
			// The row is made again in its new place.
			keepTyped();
			const now = new Date().toISOString();
			const answer = changes.submit({
				key: task.id,
				change: () => (t) =>
					t && {
						...t,
						...(byCall
							? { call_result: null, follow_up_on: null, called_at: now, called_by: me }
							: {}),
						done_at: done ? now : null,
						done_by: done ? me : null
					},
				onsaved: () => noted && dropNote(task.id),
				onstart: () => {
					// The slip is read out itself.
					announced = done ? '' : m.move_unticked({ task: title });
					const text = m.move_ticked({ task: title });
					notice = !done ? null : byCall ? undoOf(task, text) : { text, undo: task };
					savedId = null;
				},
				onfailed: () => {
					announced = '';
					if (notice?.undo?.id === task.id) notice = null;
				}
			})(input);
			// Out of the few that show: on from where the next one is.
			void refocus(
				() => document.getElementById(`tick-${task.id}`) ?? document.getElementById('move-title')
			);
			return answer;
		};
	}

	/** Takes back what the slip says; the task is where it was, with the focus on it. */
	const undo: SubmitFunction = (input) => {
		if (!notice?.undo) return input.cancel();
		const task = notice.undo;
		if (notice.call) {
			const answer = changes.submit({
				key: task.id,
				change: () => (t) => t && { ...t, ...callOf(task), done_at: null },
				onstart: () => {
					announced = m.move_call_undone();
					notice = null;
				},
				onfailed: () => (announced = '')
			})(input);
			void refocus(() => document.getElementById(`contact-${task.id}`));
			return answer;
		}
		return tick({ ...task, done_at: 'done' })(input);
	};

	/** "I'll take it", for a task that is both members'. */
	function take(task: Task): SubmitFunction {
		const title = titleOf(task);
		return (input) => {
			if (sameTap()) return input.cancel();
			const answer = changes.submit({
				key: task.id,
				change: () => (t) => t && { ...t, assignee_id: me },
				onstart: () => (announced = m.move_taken({ task: title })),
				onfailed: () => (announced = '')
			})(input);
			void refocus(() => document.getElementById(`edit-${task.id}`));
			return answer;
		};
	}

	/** Hands a task back: it is both members' again. */
	function share(task: Task): SubmitFunction {
		const title = titleOf(task);
		return (input) => {
			if (sameTap()) return input.cancel();
			const answer = changes.submit({
				key: task.id,
				change: () => (t) => t && { ...t, assignee_id: null },
				onstart: () => (announced = m.move_shared({ task: title })),
				onfailed: () => (announced = '')
			})(input);
			void refocus(() => document.getElementById(`edit-${task.id}`));
			return answer;
		};
	}

	const remove = (id: string) =>
		confirmed(
			() => m.move_remove_task_confirm(),
			changes.submit({
				key: id,
				change: () => () => null,
				onstart: () => {
					announced = m.move_removed();
					// On to the task that takes its place, or the one before.
					const order = groups.flatMap((entry) => entry.tasks);
					const at = order.findIndex((task) => task.id === id);
					const next = order[at + 1] ?? order[at - 1];
					void refocus(() => document.getElementById(next ? `tick-${next.id}` : 'move-title'));
				},
				onfailed: () => (announced = '')
			})
		);

	let editing = $state<string | null>(null);
	/** The task that was just saved, which says so itself. */
	let savedId = $state<string | null>(null);
	let savedText = $state('');
	/** Closes the task's form once it is saved, and brings the task back into view. */
	const saveTask: SubmitFunction = (input) => {
		const to = input.formData.get('assignee_id');
		const was = input.formData.get('was_assignee_id');
		const receiver = to !== was && to !== me && members.find(({ id }) => id === to);
		savedText = receiver ? m.move_saved_given({ name: receiver.name }) : m.move_saved();
		return savedTask(input);
	};
	const savedTask = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			const saved = editing;
			if (saved) delete typed[saved];
			editing = null;
			savedId = saved;
			announced = savedText;
			void afterUpdate().then(() => {
				const row = document.getElementById(`task-${saved}`);
				// No longer among those that show.
				if (!document.getElementById(`edit-${saved}`)) notice = { text: savedText, undo: null };
				row?.scrollIntoView({ block: 'center' });
				document.getElementById(`edit-${saved}`)?.focus({ preventScroll: true });
			});
		}
	});

	/** The tasks without a contact where one is being written. */
	const contactsOpen = new SvelteSet<string>();
	const saveContact = (id: string) =>
		kept({
			reset: false,
			after: (type) => {
				if (type !== 'success') {
					announced = '';
					void afterUpdate().then(() =>
						document
							.querySelector<HTMLElement>(`form[data-keep="contact-${id}"] [aria-invalid="true"]`)
							?.focus()
					);
					return;
				}
				delete typed[`contact-${id}`];
				contactsOpen.delete(id);
				if (editing === id) editing = null;
				announced = m.move_saved();
				void refocus(() => document.getElementById(`contact-${id}`));
			}
		});
	const saveNote = (id: string) =>
		kept({
			after: (type) => {
				if (type !== 'success') return;
				delete typed[`note-${id}`];
				announced = m.move_saved();
				void refocus(() => document.getElementById(`call-note-${id}`));
			}
		});

	/** What is being written in the field for a new task; it stays when the plan folds. */
	let quick = $state('');
	let quickDropped = $state('');
	let changingDate = $state(false);
	const saveDate = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			changingDate = false;
			void refocus(() => document.getElementById('change-date'));
		}
	});
	/** Opens the form of a task that was just added, for its date, who does it and a note. */
	async function edit(id: string) {
		keepTyped();
		if (all) show('all');
		else pinned = id;
		opened.add(id);
		editing = id;
		await afterUpdate();
		const summary = document.getElementById(`edit-${id}`);
		summary?.scrollIntoView({ block: 'center' });
		summary?.focus({ preventScroll: true });
	}
	/** The task form that came back: "new" or a task's id. */
	const backId = $derived((form?.id as string | undefined) ?? null);
	const backErrors = $derived((form?.taskErrors as TaskErrors | undefined) ?? null);
	const backValues = $derived((form?.taskValues as Record<string, string> | undefined) ?? null);
	const moveInError = $derived(form?.moveInError as 'required' | 'invalid' | undefined);
	const added = $derived(
		form?.added as { id: string; title: string | null; due_on: string | null } | undefined
	);
	const rescheduled = $derived(form?.rescheduled as { moved: number; kept: number } | undefined);

	/** The tasks opened among the next few; the first one always is. */
	const opened = new SvelteSet<string>();
	// A form that came back shows what is wrong.
	$effect(() => {
		if (backId && backId !== 'new') opened.add(backId);
	});

	/**
	 * What is typed in the plan's forms and not saved, by a task's id, or
	 * its contact's ("contact-…") or call's ("note-…"):
	 * they are made again when the plan folds or unfolds.
	 */
	const typed = $state<Record<string, Record<string, string>>>({});
	function keepTyped() {
		for (const form of document.querySelectorAll<HTMLFormElement>('form[data-keep]')) {
			const changed = [...form.elements].some((field) =>
				field instanceof HTMLSelectElement
					? [...field.options].some((option) => option.selected !== option.defaultSelected)
					: (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
						field.value !== field.defaultValue
			);
			if (!changed) continue;
			const fields = Object.fromEntries(
				[...new FormData(form)].filter((field): field is [string, string] => {
					return typeof field[1] === 'string';
				})
			);
			const key = form.dataset.keep ?? '';
			typed[key] = fields;
			// What is half written stays open.
			opened.add(key.replace(/^(contact|note)-/, ''));
			if (key.startsWith('contact-')) contactsOpen.add(key.slice('contact-'.length));
		}
	}

	function show(to: typeof view) {
		keepTyped();
		held.clear();
		view = to;
	}
	async function unfold(to: typeof view = 'all') {
		show(to);
		open = true;
		await afterUpdate();
		document.getElementById('move-title')?.focus({ preventScroll: true });
	}
	async function foldUp() {
		keepTyped();
		held.clear();
		open = changingDate = false;
		pinned = null;
		// What is half written stays open.
		if (editing && !(editing in typed) && !(`contact-${editing}` in typed)) editing = null;
		await afterUpdate();
		const title = document.getElementById('move-title');
		title?.scrollIntoView({ block: 'center' });
		title?.focus({ preventScroll: true });
	}
</script>

<p class="visually-hidden" role="status">{announced}</p>

{#snippet costsLink()}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `costsUrl` -->
	<a class="tap" href={costsUrl}>{costsText} →</a>
{/snippet}

{#snippet furnishing()}
	{#if data.furnishing.state === 'ready'}
		<PrintFurnishing
			listingId={data.listing.id}
			signs={data.furnishing.signs}
			unplaced={data.furnishing.unplaced}
			inMovePlan
		/>
	{:else if data.furnishing.state === 'empty'}
		<p>
			{m.move_furnishing_empty()}
			<a class="tap" href={furnitureUrl}>{m.move_furnishing_place()} →</a>
		</p>
	{/if}
{/snippet}

{#snippet addTool()}
	<QuickAdd
		bind:text={quick}
		bind:dropped={quickDropped}
		listingId={data.listing.id}
		today={data.today}
		errors={backId === 'new' ? backErrors : null}
		added={added && tasks.find(({ id }) => id === added.id) ? added : null}
		onedit={(id: string) => void edit(id)}
	/>
{/snippet}

{#snippet moveInDay()}
	<li class="move-in-day">{m.move_in_on_day({ date: date(moveIn) })}</li>
{/snippet}

{#snippet contactForm(task: Task)}
	{@const back = form?.contactOf === task.id}
	<ContactForm
		id={task.id}
		contact={task.contact}
		contacts={contacts.filter(({ id }) => id !== task.contact_id)}
		usedFor={tasks
			.filter((t) => t.id !== task.id && t.contact_id && t.contact_id === task.contact_id)
			.map(titleOf)}
		typed={back ? (form?.contactValues as Record<string, string>) : typed[`contact-${task.id}`]}
		errors={back ? (form?.contactErrors as ContactErrors) : null}
		save={saveContact(task.id)}
	/>
{/snippet}

{#snippet row(task: Task, full: boolean, opens = false)}
	{@const title = titleOf(task)}
	{@const ownDay = deadline(task)}
	{@const calledLast = called(task)}
	{@const contactBack = form?.contactOf === task.id}
	<li
		class="task"
		class:done={task.done_at}
		class:closed={!full}
		class:late={groupOf(task, moveIn, data.today) === 'late'}
		class:sought={sought.includes(task.id)}
		id="task-{task.id}"
		tabindex="-1"
	>
		<form method="POST" action="?/done" use:enhance={(input) => tick(task)(input)}>
			<input type="hidden" name="id" value={task.id} />
			<input type="hidden" name="done" value={task.done_at ? 'no' : 'yes'} />
			<button
				type="submit"
				id="tick-{task.id}"
				class="tick"
				aria-label={task.done_at ? m.move_untick({ task: title }) : m.move_tick({ task: title })}
			>
				<span class="box">
					{#if task.done_at}
						<svg viewBox="0 0 12 12" aria-hidden="true">
							<path d="M2.5 6.5 5 9l4.5-6" />
						</svg>
					{/if}
				</span>
			</button>
		</form>
		<div class="body">
			{#if opens}
				<h3>
					<button
						type="button"
						class="name"
						aria-expanded={full}
						onclick={() => (full ? opened.delete(task.id) : opened.add(task.id))}
					>
						{title}
						<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4 2 4 4-4 4" /></svg>
					</button>
				</h3>
			{:else}
				<h3>{title}</h3>
			{/if}
			<p class="meta">
				{#if doneBy(task)}
					{doneBy(task)}
				{:else}
					<span class="due">
						{dueText(task)}
					</span>
					{#if ownDay}<span class:own-late={ownDay.late}>· {ownDay.text}</span>{/if}
					{#if members.length > 1}<span>· {who(task)}</span>{/if}
				{/if}
			</p>
			{#if !full && task.contact}
				{#if calledLast}<p class="meta">{calledLast}</p>{/if}
				{#if shownView === 'call' && all && task.contact.phone}
					<p class="ring">
						<a class="tap" href="tel:{task.contact.phone}" rel="external">
							{m.move_call_ring({ name: task.contact.name })}
						</a>
					</p>
				{/if}
			{/if}
			<!-- Only hidden when folded, so that what is typed in it stays. -->
			<div hidden={!full}>
				{#if savedId === task.id}<p class="success">{savedText}</p>{/if}
				{#if !task.done_at}
					{#if task.kind === 'notice' && task.notice_months}
						{@const warning: string | null =
							task.due_on && noticeWarning(task.due_on, task.notice_months, moveIn)}
						{#if warning}<p class="warning notice-warning">{warning}</p>{/if}
						<p class="hint">{noticeHint(task.notice_months, moveIn)}</p>
					{:else if task.kind === 'registration'}
						<p class="hint">
							{m.move_hint_registration()}
							<a
								class="tap"
								href="https://www.skatteverket.se/flytta"
								target="_blank"
								rel="noopener noreferrer external"
							>
								{m.move_hint_registration_link()} ↗
							</a>
						</p>
						<p>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `listsUrl` -->
							<a class="tap" href="{listsUrl}?list=tell">{m.move_hint_registration_list()} →</a>
						</p>
					{:else if task.kind === 'cleaning' && task.due_on && task.due_on < moveIn}
						<p class="hint">{m.move_hint_cleaning()}</p>
					{:else if hints[task.kind]}
						<p class="hint">{hints[task.kind]?.()}</p>
					{/if}
				{/if}
				{#if task.contact}
					<TaskContact
						{task}
						contact={task.contact}
						{title}
						today={data.today}
						called={calledLast}
						followUp={firstFollowUp(task, moveIn, data.today)}
						typedNote={typed[`note-${task.id}`]?.call_note}
						noteBack={form?.noteOf === task.id
							? { error: String(form.noteError), value: String(form.noteValue) }
							: null}
						onresult={call(task)}
						saveNote={saveNote(task.id)}
					/>
				{:else if !task.done_at && asksWhoToCall(task.kind, moveIn, data.today)}
					<details
						class="edit"
						open={contactsOpen.has(task.id) || contactBack}
						ontoggle={(event) => {
							if (event.currentTarget.open) contactsOpen.add(task.id);
							else contactsOpen.delete(task.id);
						}}
					>
						<summary id="contact-{task.id}" aria-label={m.move_contact_add_label({ task: title })}>
							{m.move_contact_add()}
						</summary>
						{@render contactForm(task)}
					</details>
				{/if}
				{#if task.note}<p class="note">{task.note}</p>{/if}
				{#if task.kind === 'photos' && inspectable}
					<p><a class="tap" href={inspectionUrl}>{m.inspection_link()} →</a></p>
				{/if}
				{#if task.kind === 'prepare' || task.kind === 'handover'}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `dayUrl` -->
					<p><a class="tap" href={dayUrl}>{m.day_title()} →</a></p>
				{/if}
				{#if task.kind === 'sorting' && !task.done_at}
					<p class="ways-on">
						<a class="tap" href={resolve('/(app)/us/furniture')}>{m.move_sorting_furniture()} →</a>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `listsUrl` -->
						<a class="tap" href="{listsUrl}?list=part">{m.move_sorting_list()} →</a>
					</p>
				{/if}
				{#if task.kind === 'boxes'}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `boxesUrl` -->
					<p><a class="tap" href="{boxesUrl}?unpack">{m.boxes_unpack_link()} →</a></p>
				{/if}
				{#if task.kind === 'furnishing'}
					<div class="furnishing">{@render furnishing()}</div>
				{/if}
				<div class="actions">
					{#if members.length > 1 && !task.assignee_id && !task.done_at}
						<form method="POST" action="?/take" use:enhance={(input) => take(task)(input)}>
							<input type="hidden" name="id" value={task.id} />
							<button
								type="submit"
								class="link take"
								aria-label={m.move_take_label({ task: title })}
							>
								{m.move_take()}
							</button>
						</form>
					{:else if members.length > 1 && task.assignee_id === me && !task.done_at}
						<form method="POST" action="?/share" use:enhance={(input) => share(task)(input)}>
							<input type="hidden" name="id" value={task.id} />
							<button
								type="submit"
								class="link take"
								aria-label={m.move_share_label({ task: title })}
							>
								{m.move_share()}
							</button>
						</form>
					{/if}
					<details
						class="edit"
						open={editing === task.id ||
							backId === task.id ||
							(contactBack && task.contact !== null)}
						ontoggle={(event) => {
							if (event.currentTarget.open) editing = task.id;
							else if (editing === task.id) editing = null;
						}}
					>
						<summary id="edit-{task.id}" aria-label={m.move_edit_label({ task: title })}>
							{m.move_edit()}
						</summary>
						<TaskForm
							{task}
							appTitle={taskTitle({ ...task, title: null }, language, reader)}
							{members}
							values={typed[task.id] ?? (backId === task.id ? backValues : null)}
							errors={backId === task.id ? backErrors : null}
							submit={saveTask}
							warn={(due: string) =>
								task.kind === 'notice' && task.notice_months
									? noticeWarning(due, task.notice_months, moveIn)
									: null}
						/>
						{#if task.contact}
							<h4>{m.move_contact_title()}</h4>
							{#key task.contact.id}{@render contactForm(task)}{/key}
						{/if}
						<form method="POST" action="?/remove" use:enhance={remove(task.id)} class="remove">
							<input type="hidden" name="id" value={task.id} />
							<button
								type="submit"
								class="link tap"
								aria-label={m.move_remove_task_label({ task: title })}
							>
								{m.move_remove_task()}
							</button>
						</form>
					</details>
				</div>
			</div>
		</div>
	</li>
{/snippet}

{#if !all}
	<section class="card next" aria-labelledby="move-title">
		<h2 id="move-title" tabindex="-1">
			{m.move_title()}
			<span class="so-far">{m.move_progress({ done: progress.done, total: progress.total })}</span>
		</h2>
		{@render addTool()}
		{#if upNext.length > 0}
			<ul>
				{#each upNext as task (task.id)}{@render row(
						now(task),
						task.id === next[0] || opened.has(task.id),
						task.id !== next[0]
					)}{/each}
			</ul>
		{:else if progress.total > 0}
			<p class="all-done">
				{data.boxesLeft ? m.move_tab_plan_done() : m.move_all_done()}
			</p>
		{/if}
		<div class="ways">
			{#if progress.total > 0}
				<button type="button" class="link" aria-expanded="false" onclick={() => void unfold()}>
					{m.move_show_all({ count: progress.total })}
				</button>
			{/if}
			{#if calls.length > 0}
				<button type="button" class="link" onclick={() => void unfold('call')}>
					{m.move_calls_left({ count: calls.length })}
				</button>
			{/if}
			{@render costsLink()}
		</div>
	</section>
{:else}
	{#if inTab}
		<div class="opened">
			<h2 id="move-title" tabindex="-1">
				{m.move_title()}
				<span class="so-far">
					{m.move_progress({ done: progress.done, total: progress.total })}
				</span>
			</h2>
			<button type="button" class="link" aria-expanded="true" onclick={() => void foldUp()}>
				{m.move_show_fewer()}
			</button>
		</div>
	{:else}
		<div class="summary">
			<p class="move-in">{m.move_in_on_day({ date: date(moveIn) })}</p>
			<p class="progress">{m.move_progress({ done: progress.done, total: progress.total })}</p>
		</div>
	{/if}
	{#each rents as rent (rent.key)}
		<p class="rent"><strong class="figure">{rent.days}</strong> {rent.text}</p>
	{/each}
	<p>{@render costsLink()}</p>
	{#if rescheduled && !changingDate}
		<p class="success" role="status">{m.move_date_saved(rescheduled)}</p>
	{/if}
	{#if !data.signed}
		<p class="warning" role="status">{m.move_no_longer_signed()}</p>
	{/if}
	{#if !inTab}
		{#if unsent}
			<p class="warning">
				{m.inspection_unsent()}
				<a class="tap" href={inspectionUrl}>{m.inspection_link()}</a>
			</p>
		{/if}
		{#if unsentBoxes}
			<p class="warning">
				{m.boxes_unsent()}
				<a class="tap" href={boxesUrl}>{m.boxes_link()}</a>
			</p>
		{/if}
		<!-- Always near the top: a box is looked up long after its task is done. -->
		<p class="boxes">
			<a class="button secondary" href={boxesUrl}>{boxesLink}</a>
			<a class="button secondary" href={listsUrl}>{m.lists_title()}</a>
		</p>
	{/if}

	{@render addTool()}

	<div class="tools">
		<details class="tool" bind:open={changingDate}>
			<summary id="change-date">{m.move_change_date()}</summary>
			<form method="POST" action="?/reschedule" use:enhance={saveDate} class="date-form">
				<input type="hidden" name="listing" value={data.listing.id} />
				<label>
					{m.move_form_date()}
					<input
						type="date"
						name="move_in_on"
						defaultValue={(form?.moveInValue as string | undefined) || moveIn}
						required
						aria-invalid={moveInError ? true : undefined}
						aria-describedby="date-hint"
					/>
				</label>
				{#if moveInError}
					<p class="error small" role="alert" id="date-hint">
						{moveInError === 'required' ? m.move_error_date_required() : m.move_error_date()}
					</p>
				{:else}
					<p class="muted small" id="date-hint">{m.move_change_date_hint()}</p>
				{/if}
				<button type="submit">{m.move_change_date_save()}</button>
			</form>
		</details>
	</div>

	{#if progress.total > 0 && progress.done === progress.total}
		<p class="all-done">{data.boxesLeft ? m.move_tab_plan_done() : m.move_all_done()}</p>
	{/if}

	{#if shares}
		<p class="shares">
			{m.move_shares({
				left: [
					m.move_shares_you({ count: shares.mine }),
					m.move_shares_other({ name: members[1].name, count: shares.theirs }),
					...(shares.both === 0
						? []
						: [
								shares.both === 1
									? m.move_shares_both_one()
									: m.move_shares_both({ count: shares.both })
							])
				].join(', ')
			})}
		</p>
	{/if}
	{#if views.length > 1}
		<div
			class="feed-views views"
			role="group"
			aria-label={m.move_view_label()}
			{@attach travellingMark}
		>
			{#each views as { key, label } (key)}
				<button type="button" aria-pressed={shownView === key} onclick={() => show(key)}>
					{label}
				</button>
			{/each}
		</div>
	{/if}

	{#each groups as entry (entry.key)}
		{@const { group, key, tasks: inGroup } = entry}
		<section class="card group" class:late={group === 'late'} aria-labelledby="group-{key}">
			<h2 id="group-{key}">
				{groupLabel(entry)}
				{#if inGroup.length > 0}<span class="count">{inGroup.length}</span>{/if}
			</h2>
			<ul>
				{#each inGroup as task, i (task.id)}
					{#if entry.moveInAt === i}{@render moveInDay()}{/if}
					<!-- Whom to call next is open; the others say how things stand. -->
					{@const folds = group === 'call' && i > 0}
					{@render row(now(task), !folds || opened.has(task.id), folds)}
				{/each}
				{#if entry.moveInAt === inGroup.length}{@render moveInDay()}{/if}
			</ul>
		</section>
	{/each}

	{#if inTab}
		<p class="fold-end">
			<button type="button" class="link" onclick={() => void foldUp()}>
				{m.move_show_fewer()}
			</button>
		</p>
	{/if}

	<div class="foot" class:in-tab={inTab}>
		{#if inspectable && !tasks.some((task) => task.kind === 'photos')}
			<!-- The task that leads there was removed. -->
			<p><a class="tap" href={inspectionUrl}>{m.inspection_link()} →</a></p>
		{/if}
		{#if data.signed && !tasks.some((task) => task.kind === 'furnishing')}
			<!-- The plan was made before the floor plan had a scale, or the task was removed. -->
			{@render furnishing()}
		{/if}
		<p class="muted small">{m.move_reminders_note()}</p>
		<p class="muted small">{m.move_dates_note()}</p>
		<form
			method="POST"
			action="?/removePlan"
			use:enhance={confirmed(
				() =>
					data.boxCount > 0 ? m.move_remove_plan_confirm_boxes() : m.move_remove_plan_confirm(),
				kept()
			)}
		>
			<input type="hidden" name="listing" value={data.listing.id} />
			<button type="submit" class="danger">{m.move_remove_plan()}</button>
		</form>
	</div>
{/if}

<TickSlip bind:notice submit={undo} />

<style>
	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.1rem 1.25rem;
	}

	.summary p {
		margin: 0;
	}

	.move-in {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.progress {
		font-family: var(--font-carbon);
		font-weight: 700;
		color: var(--color-carbon);
	}

	.rent {
		margin: 0.15rem 0 0;
	}

	.boxes {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.6rem 0 0.35rem;
	}

	.figure {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	/* Side by side while closed; an open one takes the whole row. */
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.5rem;
		margin-bottom: 0.75rem;
	}

	.tool[open] {
		flex-basis: 100%;
		padding-bottom: 0.75rem;
	}

	.all-done {
		margin: 0 0 0.75rem;
		font-size: 1.05rem;
		font-weight: 700;
	}

	.shares {
		margin: 0 0 0.5rem;
	}

	.views {
		margin-bottom: 0.75rem;
	}

	.tool summary,
	.edit summary {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		cursor: pointer;
		color: var(--color-accent);
		font-weight: 600;
	}

	.date-form {
		display: grid;
		gap: 0.5rem;
		max-width: 20rem;
		margin: 0;
	}

	.date-form p {
		margin: 0;
	}

	.date-form button {
		justify-self: start;
	}

	.group h2,
	.next h2,
	.opened h2 {
		margin-top: 0;
	}

	/* The count goes under the title when large text leaves no room beside it. */
	.next h2,
	.opened h2 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
	}

	.next h2:focus,
	.opened h2:focus {
		outline: none;
	}

	.next {
		margin-bottom: 1.5rem;
	}

	/* The links are as high as a finger, close under the last task. */
	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 1.5rem;
		margin-top: 0.25rem;
	}

	.ways button,
	.fold-end button,
	.opened button {
		min-height: 2.75rem;
	}

	.opened {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.fold-end {
		margin: 0;
	}

	.opened h2 {
		margin-bottom: 0.25rem;
	}

	.group.late h2 {
		color: var(--color-error);
	}

	.count {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	/* As on the home's page: words, not part of the heading's capitals. */
	.so-far {
		font-family: var(--font-carbon);
		font-size: 1rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--color-carbon);
	}

	.group ul,
	.next ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.task {
		display: grid;
		grid-template-columns: 2.75rem minmax(0, 1fr);
		gap: 0 0.25rem;
		margin: 0 0 0 -0.6rem;
		padding: 0.5rem 0 0.25rem;
	}

	.task:focus {
		outline: none;
	}

	.task.sought,
	.task.sought:focus {
		background: color-mix(in srgb, var(--color-action) 9%, var(--color-surface));
		outline: 2px solid var(--color-action);
		outline-offset: -1px;
		border-radius: var(--radius);
	}

	.task + .task {
		border-top: 1px dashed var(--color-keyline);
	}

	/* The day every date hangs on, in its place among them. */
	.move-in-day {
		margin: 0.25rem 0;
		padding: 0.6rem 0;
		border-block: 2px solid var(--color-accent);
		font-weight: 700;
	}

	.move-in-day + .task {
		border-top: 0;
	}

	.task form {
		margin: 0;
	}

	/* One row while the form is closed; open, it goes below on its own. */
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1.5rem;
	}

	.actions .edit[open] {
		flex-basis: 100%;
	}

	.take {
		min-height: 2.75rem;
	}

	/* The whole square is the target; the box inside is what is seen. */
	.tick {
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
	}

	.box {
		display: grid;
		place-items: center;
		width: 1.4rem;
		height: 1.4rem;
		border: 2px solid var(--color-accent);
		border-radius: var(--radius);
		background: var(--color-surface);
	}

	.done .box {
		border-color: var(--color-success);
	}

	.box svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: var(--color-success);
		stroke-width: 2;
	}

	@media (hover: hover) {
		.tick:hover {
			background: none;
		}

		.tick:hover .box {
			background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface));
		}
	}

	.body {
		padding-top: 0.55rem;
		overflow-wrap: anywhere;
		/* Only long words, and with a hyphen: large text leaves little room. */
		hyphens: auto;
		hyphenate-limit-chars: 6 3 3;
	}

	.body p {
		margin: 0.15rem 0 0;
	}

	.body h3 {
		margin: 0;
		font-family: var(--font-body);
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: 0;
		text-transform: none;
	}

	/* As much under the text as over it, when there are no buttons under it. */
	.task.closed {
		padding-bottom: 1rem;
	}

	/* All of a closed task opens it, except its box. */
	.closed .body {
		position: relative;
	}

	.name::after {
		content: '';
		position: absolute;
		inset: -0.65rem 0;
	}

	.closed .name::after {
		inset: -0.5rem 0 -1rem;
	}

	.closed .name {
		position: static;
	}

	.name {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		width: 100%;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: start;
		text-transform: none;
	}

	.name svg {
		flex: none;
		width: 0.9rem;
		height: 0.9rem;
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.75;
	}

	.name[aria-expanded='true'] svg {
		rotate: 90deg;
	}

	@media (hover: hover) {
		.name:hover {
			background: none;
			color: inherit;
			text-decoration: underline;
		}
	}

	.done h3 {
		font-weight: 400;
		color: var(--color-muted);
		text-decoration: line-through;
	}

	.meta {
		font-size: 0.875rem;
	}

	.task.late .due {
		font-weight: 700;
		color: var(--color-error);
	}

	.own-late {
		font-weight: 700;
		color: var(--color-error);
	}

	/* Over the tap that opens the row. */
	.ring {
		position: relative;
		z-index: 1;
		width: fit-content;
	}

	.task .ring .tap {
		display: inline-block;
		padding-block: 0.6rem;
		margin-block: 0;
	}

	.edit h4 {
		margin: 1.25rem 0 0.35rem;
		font-family: var(--font-body);
		font-size: 1rem;
		letter-spacing: 0;
		text-transform: none;
	}

	.hint,
	.note {
		max-width: 38rem;
		font-size: 0.875rem;
	}

	.body .notice-warning {
		max-width: 38rem;
		margin: 0.35rem 0;
		font-size: 0.875rem;
	}

	.hint {
		color: var(--color-muted);
	}

	.ways-on {
		display: flex;
		flex-wrap: wrap;
		/* Each keeps its height for the thumb when they stand on two lines. */
		gap: 1.6rem 1.25rem;
		padding-block: 0.2rem;
	}

	.furnishing {
		margin-top: 0.5rem;
	}

	.note {
		white-space: pre-line;
	}

	/* The whole 44px of touch, without moving the text around it. */
	.task .tap {
		padding-block: 0.85rem;
		margin-block: -0.85rem;
	}

	.edit .remove {
		margin: 1rem 0 0.75rem;
	}

	.foot {
		display: grid;
		gap: 0.5rem;
		max-width: 40rem;
	}

	/* Clear of the rows that come after it on a phone. */
	.foot.in-tab {
		margin-bottom: 2rem;
	}

	.foot p {
		margin: 0;
	}

	.foot form {
		margin: 0.75rem 0 0;
	}
</style>
