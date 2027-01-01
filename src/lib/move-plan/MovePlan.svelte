<script lang="ts">
	import { tick as afterUpdate } from 'svelte';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { hasKeptInspection } from '#lib/inspection.ts';
	import { hasKeptBoxes } from '#lib/moving-boxes.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import {
		doubleRent,
		genitive,
		groupOf,
		groupTasks,
		isAsap,
		nearDate,
		noticeAdvice,
		noticeDateProblem,
		planState,
		taskTitle,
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
	import { daysBetween, formatQueueDate } from '#lib/queues.ts';
	import TickSlip from '#lib/move-plan/TickSlip.svelte';
	import type { MoveTaskRow } from '#lib/supabase/database.types.ts';
	import type { Furnishing } from '#lib/plan-print.ts';
	import PrintFurnishing from './PrintFurnishing.svelte';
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
		| 'due_changed'
		| 'assignee_id'
		| 'home_of'
		| 'notice_months'
		| 'note'
		| 'done_at'
	>;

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
			signed: boolean;
			inspected: boolean;
			boxCount: number;
			/** Boxes that are not unpacked yet, when Flytten knows. */
			boxesLeft?: number;
			furnishing: Furnishing;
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
	let sought = $state('');
	afterNavigate(({ to }) => void seek(to?.url.hash ?? ''));
	async function seek(hash: string) {
		sought = hash.startsWith('#task-') ? hash.slice('#task-'.length) : '';
		if (!sought) return;
		if (!document.getElementById(`task-${sought}`)) {
			open = true;
			await afterUpdate();
		}
		const row = document.getElementById(`task-${sought}`);
		row?.scrollIntoView({ block: 'center' });
		row?.focus({ preventScroll: true });
	}

	const me = $derived(data.userId);

	// Ticks and removals show at the tap and are saved in the background.
	const changes = new Optimistic<Task | null>();
	const tasks = $derived(
		data.plan.tasks.map((task) => changes.over(task.id, task)).filter((task) => task !== null)
	);
	const moveIn = $derived(data.plan.move_in_on);
	const progress = $derived(planState(tasks, moveIn, data.today, me));
	/** What Flytten shows of it: the next few, as they come. */
	const upNext = $derived(
		progress.order.slice(0, SHOWN).flatMap((id) => tasks.find((task) => task.id === id) ?? [])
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
	let onlyMine = $state(false);
	const notMine = (task: Task) => task.assignee_id !== null && task.assignee_id !== me;
	const split = $derived(tasks.some(notMine));
	const groups = $derived(
		groupTasks(
			tasks.filter((task) => !(split && onlyMine && notMine(task))),
			moveIn,
			data.today
		)
	);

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

	const date = (day: string) => formatQueueDate(day, language);

	/** When a task is to be done, said as near as it is. */
	function dueText(task: Task): string {
		if (!task.due_on) return m.move_due_none();
		const day = nearDate(task.due_on, data.today, language);
		if (task.done_at) return m.move_due({ date: day });
		if (groupOf(task, moveIn, data.today) === 'late') return m.move_tab_due_late({ date: day });
		if (isAsap(task, moveIn)) return m.move_due_asap();
		if (task.due_on === data.today) return m.move_tab_due_today();
		if (daysBetween(data.today, task.due_on) === 1) return m.move_tab_due_tomorrow();
		return m.move_due({ date: day });
	}
	/** "1 december", for a date whose year is plain from the one beside it. */
	const shortDate = (day: string) =>
		new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${day}T12:00:00Z`));

	/** "Februari 2027" for later tasks, which come month by month. */
	function groupLabel({ group, month }: TaskGroup<Task>): string {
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

	/** What was just done, in a slip at the bottom of the screen; a tick with its undo. */
	let notice = $state<{ text: string; undo: Task | null } | null>(null);

	function tick(task: Task): SubmitFunction {
		const done = !task.done_at;
		const title = titleOf(task);
		return (input) => {
			// The next task slides up under the finger.
			if (sameTap()) return input.cancel();
			const answer = changes.submit({
				key: task.id,
				change: () => (t) => t && { ...t, done_at: done ? new Date().toISOString() : null },
				onstart: () => {
					// The slip is read out itself.
					announced = done ? '' : m.move_unticked({ task: title });
					notice = done ? { text: m.move_ticked({ task: title }), undo: task } : null;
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

	/** Takes back the tick in the slip; the task is where it was, with the focus on it. */
	const undoTick: SubmitFunction = (input) => {
		if (!notice?.undo) return input.cancel();
		const task = notice.undo;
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
	/** Closes the task's form once it is saved, and brings the task back into view. */
	const saveTask = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			const saved = editing;
			if (saved) delete typed[saved];
			editing = null;
			savedId = saved;
			announced = m.move_saved();
			void afterUpdate().then(() => {
				const row = document.getElementById(`task-${saved}`);
				// No longer among those that show.
				if (!document.getElementById(`edit-${saved}`))
					notice = { text: m.move_saved(), undo: null };
				row?.scrollIntoView({ block: 'center' });
				document.getElementById(`edit-${saved}`)?.focus({ preventScroll: true });
			});
		}
	});

	let adding = $state(false);
	let changingDate = $state(false);
	const saveDate = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			changingDate = false;
			void refocus(() => document.getElementById('change-date'));
		}
	});
	const addTask = kept({
		after: (type) => {
			// Ready for the next one.
			if (type !== 'success') return;
			delete typed.new;
			document.getElementById('title-new')?.focus({ preventScroll: true });
		}
	});
	/** The task form that came back: "new" or a task's id. */
	const backId = $derived((form?.id as string | undefined) ?? null);
	const backErrors = $derived((form?.taskErrors as TaskErrors | undefined) ?? null);
	const backValues = $derived((form?.taskValues as Record<string, string> | undefined) ?? null);
	const moveInError = $derived(form?.moveInError as 'required' | 'invalid' | undefined);
	const added = $derived(form?.added as { id: string; title: string | null } | undefined);
	const rescheduled = $derived(form?.rescheduled as { moved: number; kept: number } | undefined);

	/** The tasks opened among the next few; the first one always is. */
	const opened = new SvelteSet<string>();
	// A form that came back shows what is wrong.
	$effect(() => {
		if (backId && backId !== 'new') opened.add(backId);
	});

	/**
	 * What is typed in the plan's forms and not saved, by "new" or a task's id:
	 * they are made again when the plan folds or unfolds.
	 */
	const typed = $state<Record<string, Record<string, string>>>({});
	function keepTyped() {
		for (const form of document.querySelectorAll<HTMLFormElement>('form.task-form')) {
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
			typed[fields.id ?? 'new'] = fields;
		}
	}

	async function unfold() {
		keepTyped();
		open = true;
		await afterUpdate();
		document.getElementById('move-title')?.focus({ preventScroll: true });
	}
	async function foldUp() {
		keepTyped();
		open = changingDate = false;
		// What is half written stays open.
		adding &&= 'new' in typed;
		if (editing && editing in typed) opened.add(editing);
		else editing = null;
		await afterUpdate();
		const title = document.getElementById('move-title');
		title?.scrollIntoView({ block: 'center' });
		title?.focus({ preventScroll: true });
	}
</script>

<p class="visually-hidden" role="status">{announced}</p>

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
	<details
		class="tool"
		open={adding || backId === 'new'}
		ontoggle={(event) => (adding = event.currentTarget.open)}
	>
		<summary>{m.move_add_title()}</summary>
		{#if added}
			<p class="success" role="status">
				{m.move_added({ task: added.title ?? '' })}
				<a
					class="tap"
					href="#task-{added.id}"
					onclick={(event) => {
						// Folded, it may not be among the next few.
						event.preventDefault();
						onlyMine = false;
						void seek(`#task-${added.id}`);
					}}
				>
					{m.move_added_show()}
				</a>
			</p>
		{/if}
		<TaskForm
			listingId={data.listing.id}
			{members}
			values={typed.new ?? (backId === 'new' ? backValues : null)}
			errors={backId === 'new' ? backErrors : null}
			submit={addTask}
		/>
	</details>
{/snippet}

{#snippet moveInDay()}
	<li class="move-in-day">{m.move_in_on_day({ date: date(moveIn) })}</li>
{/snippet}

{#snippet row(task: Task, full: boolean, opens = false)}
	{@const title = titleOf(task)}
	<li
		class="task"
		class:done={task.done_at}
		class:closed={!full}
		class:late={groupOf(task, moveIn, data.today) === 'late'}
		class:sought={sought === task.id}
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
				<span class="due">
					{dueText(task)}
				</span>
				{#if members.length > 1}<span>· {who(task)}</span>{/if}
			</p>
			<!-- Only hidden when folded, so that what is typed in it stays. -->
			<div hidden={!full}>
				{#if savedId === task.id}<p class="success">{m.move_saved()}</p>{/if}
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
				{#if task.note}<p class="note">{task.note}</p>{/if}
				{#if task.kind === 'photos' && inspectable}
					<p><a class="tap" href={inspectionUrl}>{m.inspection_link()} →</a></p>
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
					{/if}
					<details
						class="edit"
						open={editing === task.id || backId === task.id}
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
		{#if upNext.length > 0}
			<ul>
				{#each upNext as task, i (task.id)}{@render row(
						task,
						i === 0 || opened.has(task.id),
						i > 0
					)}{/each}
			</ul>
		{:else if progress.total > 0}
			<p class="all-done">
				{data.boxesLeft ? m.move_tab_plan_done() : m.move_all_done()}
			</p>
		{/if}
		<div class="ways">
			{#if progress.total > 0}
				<button type="button" class="link" aria-expanded="false" onclick={unfold}>
					{m.move_show_all({ count: progress.total })}
				</button>
			{/if}
			{@render addTool()}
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

	<div class="tools">
		{@render addTool()}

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

	{#if split}
		<div
			class="feed-views views"
			role="group"
			aria-label={m.move_view_label()}
			{@attach travellingMark}
		>
			<button type="button" aria-pressed={!onlyMine} onclick={() => (onlyMine = false)}>
				{m.move_view_all()}
			</button>
			<button type="button" aria-pressed={onlyMine} onclick={() => (onlyMine = true)}>
				{m.move_view_mine()}
			</button>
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
					{@render row(task, true)}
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

<TickSlip bind:notice submit={undoTick} />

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

	.ways .tool[open] {
		flex-basis: 100%;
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
	.tool .tap,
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
