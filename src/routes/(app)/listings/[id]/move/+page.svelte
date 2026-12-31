<script lang="ts">
	import { tick as afterUpdate } from 'svelte';
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { hasKeptInspection } from '#lib/inspection.ts';
	import { listingName } from '#lib/listings/labels.ts';
	import { hasKeptBoxes } from '#lib/moving-boxes.ts';
	import { travellingMark } from '#lib/motion/tab-mark.ts';
	import {
		doubleRent,
		genitive,
		groupTasks,
		isAsap,
		noticeAdvice,
		noticeDateProblem,
		planState,
		taskTitle,
		type TaskGroup,
		type PlanErrors,
		type TaskErrors
	} from '#lib/move-plan.ts';
	import {
		confirmed,
		kept,
		Optimistic,
		refocus,
		sameTap
	} from '#lib/optimistic/optimistic.svelte.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import PrintFurnishing from '../PrintFurnishing.svelte';
	import PlanForm from './PlanForm.svelte';
	import TaskForm from './TaskForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Task = NonNullable<typeof data.plan>['tasks'][number];

	/** Flytten is about this home: it then has the way to the boxes and the home. */
	const inTab = $derived((browser ? unread.move : data.move)?.id === data.listing.id);
	const inspectionUrl = $derived(
		resolve('/(app)/listings/[id]/move/inspection', { id: data.listing.id })
	);
	/** Offered for a signed home, and kept for one already inspected. */
	const inspectable = $derived(data.signed || data.inspected);
	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id: data.listing.id }));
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

	// Ticks and removals show at the tap and are saved in the background.
	const changes = new Optimistic<Task | null>();
	const tasks = $derived(
		(data.plan?.tasks ?? [])
			.map((task) => changes.over(task.id, task))
			.filter((task) => task !== null)
	);
	const moveIn = $derived(data.plan?.move_in_on ?? data.today);
	const progress = $derived(planState(tasks, moveIn, data.today));

	const language = $derived(getLocale());
	const me = $derived(data.profile.id);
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
	let noticeHeld = $state(false);
	$effect(() => {
		if (!notice) {
			noticeHeld = false;
			return;
		}
		if (noticeHeld) return;
		const shown = notice;
		const timer = setTimeout(() => {
			if (notice === shown) notice = null;
		}, 10_000);
		return () => clearTimeout(timer);
	});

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
			void refocus(() => document.getElementById(`tick-${task.id}`));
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
			editing = null;
			savedId = saved;
			announced = m.move_saved();
			void afterUpdate().then(() => {
				const row = document.getElementById(`task-${saved}`);
				// Now the other member's, and only one's own are shown.
				if (!row) notice = { text: m.move_saved(), undo: null };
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
			if (type === 'success') document.getElementById('title-new')?.focus({ preventScroll: true });
		}
	});
	const answerSearch = kept({
		after: () => void refocus(() => document.getElementById('search-answer'))
	});

	/** The task form that came back: "new" or a task's id. */
	const backId = $derived(form && 'id' in form ? form.id : null);
	const backErrors = $derived<TaskErrors | null>(
		form && 'taskErrors' in form ? (form.taskErrors ?? null) : null
	);
	const backValues = $derived(form && 'taskValues' in form ? (form.taskValues ?? null) : null);
	const planErrors = $derived<PlanErrors>((form && 'planErrors' in form && form.planErrors) || {});
	const planValues = $derived(form && 'planValues' in form ? (form.planValues ?? null) : null);
	const moveInError = $derived(form && 'moveInError' in form ? form.moveInError : null);
	const suggested = $derived(
		data.listing.available_from && data.listing.available_from >= data.today
			? data.listing.available_from
			: null
	);
</script>

<svelte:head>
	<title>{m.move_title()} · {listingName(data.listing)} · {m.app_name()}</title>
</svelte:head>

<p class="back">
	{#if inTab}
		<a class="tap" href={resolve('/(app)/move')}>← {m.nav_move()}</a>
	{:else}
		<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.listing.id })}>
			← {listingName(data.listing)}
		</a>
	{/if}
</p>
<h1 id="move-title" tabindex="-1">{m.move_title()}</h1>

<p class="visually-hidden" role="status">{announced}</p>
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

{#if !data.plan}
	{#if data.inspected}
		<p><a class="tap" href={inspectionUrl}>{m.inspection_link()} →</a></p>
	{/if}
	{#if data.signed}
		<p class="intro">{m.move_intro()}</p>
		<section class="card" aria-label={m.move_create()}>
			<PlanForm {members} {suggested} values={planValues} errors={planErrors} />
		</section>
	{:else}
		<p class="intro">{m.move_not_signed()}</p>
	{/if}
{:else}
	{@const plan = data.plan}
	<div class="summary">
		<p class="move-in">{m.move_in_on_day({ date: date(plan.move_in_on) })}</p>
		<p class="progress">{m.move_progress({ done: progress.done, total: progress.total })}</p>
	</div>
	{#each rents as rent (rent.key)}
		<p class="rent"><strong class="figure">{rent.days}</strong> {rent.text}</p>
	{/each}
	{#if form && 'rescheduled' in form && form.rescheduled && !changingDate}
		<p class="success" role="status">{m.move_date_saved(form.rescheduled)}</p>
	{/if}
	{#if !data.signed}
		<p class="warning" role="status">{m.move_no_longer_signed()}</p>
	{/if}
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
	{#if !inTab}
		<!-- Always near the top: a box is looked up long after its task is done. Flytten has its own way there. -->
		<p class="boxes"><a class="button secondary" href={boxesUrl}>{boxesLink}</a></p>
	{/if}

	<div class="tools">
		<details
			class="tool"
			open={adding || backId === 'new'}
			ontoggle={(event) => (adding = event.currentTarget.open)}
		>
			<summary>{m.move_add_title()}</summary>
			{#if form && 'added' in form && form.added}
				<p class="success" role="status">
					{m.move_added({ task: form.added.title ?? '' })}
					<a class="tap" href="#task-{form.added.id}" onclick={() => (onlyMine = false)}>
						{m.move_added_show()}
					</a>
				</p>
			{/if}
			<TaskForm
				{members}
				values={backId === 'new' ? backValues : null}
				errors={backId === 'new' ? backErrors : null}
				submit={addTask}
			/>
		</details>

		<details class="tool" bind:open={changingDate}>
			<summary id="change-date">{m.move_change_date()}</summary>
			<form method="POST" action="?/reschedule" use:enhance={saveDate} class="date-form">
				<label>
					{m.move_form_date()}
					<input
						type="date"
						name="move_in_on"
						defaultValue={(form && 'moveInValue' in form && form.moveInValue) || plan.move_in_on}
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
		<p class="all-done">{m.move_all_done()}</p>
	{/if}

	{#if data.askSearch}
		<section class="card search-over" aria-labelledby="search-title">
			<h2 id="search-title">{m.move_search_title()}</h2>
			<p>{m.move_search_body()}</p>
			<form method="POST" action="?/search" use:enhance={answerSearch} class="answers">
				<button type="submit" name="over" value="yes">{m.move_search_yes()}</button>
				<button type="submit" name="over" value="no" class="secondary">
					{m.move_search_no()}
				</button>
			</form>
		</section>
	{:else if form && 'searchOver' in form}
		<p class="success" role="status" id="search-answer" tabindex="-1">
			{form.searchOver ? m.move_search_off() : m.move_search_on()}
		</p>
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

	{#snippet moveInDay()}
		<li class="move-in-day">{m.move_in_on_day({ date: date(plan.move_in_on) })}</li>
	{/snippet}

	{#each groups as entry (entry.key)}
		{@const { group, key, tasks: inGroup } = entry}
		<section class="card group" class:late={group === 'late'} aria-labelledby="group-{key}">
			<h2 id="group-{key}">
				{groupLabel(entry)}
				{#if inGroup.length > 0}<span class="count">{inGroup.length}</span>{/if}
			</h2>
			<ul>
				{#each inGroup as task, i (task.id)}
					{@const title = titleOf(task)}
					{@const asap = !task.done_at && isAsap(task, plan.move_in_on)}
					{#if entry.moveInAt === i}{@render moveInDay()}{/if}
					<li class="task" class:done={task.done_at} id="task-{task.id}">
						<form method="POST" action="?/done" use:enhance={(input) => tick(task)(input)}>
							<input type="hidden" name="id" value={task.id} />
							<input type="hidden" name="done" value={task.done_at ? 'no' : 'yes'} />
							<button
								type="submit"
								id="tick-{task.id}"
								class="tick"
								aria-label={task.done_at
									? m.move_untick({ task: title })
									: m.move_tick({ task: title })}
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
							<h3>{title}</h3>
							<p class="meta">
								<span class="due">
									{asap
										? m.move_due_asap()
										: task.due_on
											? m.move_due({ date: date(task.due_on) })
											: m.move_due_none()}
								</span>
								{#if members.length > 1}<span>· {who(task)}</span>{/if}
							</p>
							{#if savedId === task.id}<p class="success">{m.move_saved()}</p>{/if}
							{#if !task.done_at}
								{#if task.kind === 'notice' && task.notice_months}
									{@const warning: string | null =
										task.due_on && noticeWarning(task.due_on, task.notice_months, plan.move_in_on)}
									{#if warning}<p class="warning notice-warning">{warning}</p>{/if}
									<p class="hint">{noticeHint(task.notice_months, plan.move_in_on)}</p>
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
								{:else if task.kind === 'cleaning' && task.due_on && task.due_on < plan.move_in_on}
									<p class="hint">{m.move_hint_cleaning()}</p>
								{:else if hints[task.kind]}
									<p class="hint">{hints[task.kind]?.()}</p>
								{/if}
							{/if}
							{#if task.note}<p class="note">{task.note}</p>{/if}
							{#if task.kind === 'photos' && inspectable}
								<p><a class="tap" href={inspectionUrl}>{m.inspection_link()} →</a></p>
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
										values={backId === task.id ? backValues : null}
										errors={backId === task.id ? backErrors : null}
										submit={saveTask}
										warn={(due: string) =>
											task.kind === 'notice' && task.notice_months
												? noticeWarning(due, task.notice_months, plan.move_in_on)
												: null}
									/>
									<form
										method="POST"
										action="?/remove"
										use:enhance={remove(task.id)}
										class="remove"
									>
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
					</li>
				{/each}
				{#if entry.moveInAt === inGroup.length}{@render moveInDay()}{/if}
			</ul>
		</section>
	{/each}

	<div class="foot">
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
			<button type="submit" class="danger">{m.move_remove_plan()}</button>
		</form>
	</div>
{/if}

{#if notice}
	<div
		class="undo-slip"
		role="status"
		onpointerenter={() => (noticeHeld = true)}
		onpointerleave={() => (noticeHeld = false)}
		onfocusin={() => (noticeHeld = true)}
		onfocusout={() => (noticeHeld = false)}
	>
		<span class="undo-text">{notice.text}</span>
		{#if notice.undo}
			<form method="POST" action="?/done" use:enhance={undoTick}>
				<input type="hidden" name="id" value={notice.undo.id} />
				<input type="hidden" name="done" value="no" />
				<button type="submit" class="link">{m.feed_undo()}</button>
			</form>
		{/if}
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => (notice = null)}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

<style>
	.back {
		margin: 0 0 0.25rem;
		overflow-wrap: anywhere;
	}

	.intro {
		margin: 0 0 1rem;
		max-width: 40rem;
	}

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

	.answers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0;
	}

	.group h2 {
		margin-top: 0;
	}

	.group.late h2 {
		color: var(--color-error);
	}

	.count {
		font-family: var(--font-carbon);
		color: var(--color-carbon);
	}

	.group ul {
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

	.done h3 {
		font-weight: 400;
		color: var(--color-muted);
		text-decoration: line-through;
	}

	.meta {
		font-size: 0.875rem;
	}

	.late .due {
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

	.furnishing {
		margin-top: 0.5rem;
	}

	.note {
		white-space: pre-line;
	}

	/* The whole 44px of touch, without moving the text around it. */
	.back .tap,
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

	.foot p {
		margin: 0;
	}

	.foot form {
		margin: 0.75rem 0 0;
	}
</style>
