<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { listingName } from '#lib/listings/labels.ts';
	import {
		groupTasks,
		noticeAdvice,
		noticeDateProblem,
		planState,
		taskTitle,
		type MoveGroup,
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
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatQueueDate } from '#lib/queues.ts';
	import PlanForm from './PlanForm.svelte';
	import TaskForm from './TaskForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Task = NonNullable<typeof data.plan>['tasks'][number];

	// Ticks and removals show at the tap and are saved in the background.
	const changes = new Optimistic<Task | null>();
	const tasks = $derived(
		(data.plan?.tasks ?? [])
			.map((task) => changes.over(task.id, task))
			.filter((task) => task !== null)
	);
	const groups = $derived(groupTasks(tasks, data.today));
	const progress = $derived(planState(tasks, data.plan?.move_in_on ?? data.today, data.today));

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

	const date = (day: string) => formatQueueDate(day, language);
	/** "1 december", for a date whose year is plain from the one beside it. */
	const shortDate = (day: string) =>
		new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(`${day}T12:00:00Z`));

	const groupLabel: Record<MoveGroup, () => string> = {
		late: () => m.move_group_late(),
		undated: () => m.move_group_undated(),
		week: () => m.move_group_week(),
		later: () => m.move_group_later(),
		done: () => m.move_group_done()
	};

	const hints: Partial<Record<Task['kind'], () => string>> = {
		electricity: () => m.move_hint_electricity(),
		mail: () => m.move_hint_mail(),
		photos: () => m.move_hint_photos(),
		keys: () => m.move_hint_keys()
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

	function tick(task: Task): SubmitFunction {
		const done = !task.done_at;
		const title = taskTitle(task, language);
		return (input) => {
			// The next task slides up under the finger.
			if (sameTap()) return input.cancel();
			const answer = changes.submit({
				key: task.id,
				change: () => (t) => t && { ...t, done_at: done ? new Date().toISOString() : null },
				onstart: () => {
					announced = done ? m.move_ticked({ task: title }) : m.move_unticked({ task: title });
				},
				onfailed: () => (announced = '')
			})(input);
			void refocus(() => document.getElementById(`tick-${task.id}`));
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
	/** Closes the task's form once it is saved. */
	const saveTask = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			const saved = editing;
			editing = null;
			announced = m.move_saved();
			void refocus(() => document.getElementById(`edit-${saved}`));
		}
	});

	let changingDate = $state(false);
	const saveDate = kept({
		reset: false,
		after: (type) => {
			if (type !== 'success') return;
			changingDate = false;
			void refocus(() => document.getElementById('change-date'));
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
	<a class="tap" href={resolve('/(app)/listings/[id]', { id: data.listing.id })}>
		← {listingName(data.listing)}
	</a>
</p>
<h1 id="move-title" tabindex="-1">{m.move_title()}</h1>

<p class="visually-hidden" role="status">{announced}</p>
{#if form && 'actionError' in form && form.actionError}
	<p class="error" role="alert">{m.error_generic()}</p>
{/if}

{#if !data.plan}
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
	{#if form && 'rescheduled' in form && form.rescheduled && !changingDate}
		<p class="success" role="status">{m.move_date_saved()}</p>
	{/if}
	{#if !data.signed}
		<p class="warning" role="status">{m.move_no_longer_signed()}</p>
	{/if}

	<details class="change-date" bind:open={changingDate}>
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

	{#each groups as { group, tasks: inGroup } (group)}
		<section class="card group" class:late={group === 'late'} aria-labelledby="group-{group}">
			<h2 id="group-{group}">
				{groupLabel[group]()} <span class="count">{inGroup.length}</span>
			</h2>
			<ul>
				{#each inGroup as task (task.id)}
					{@const title = taskTitle(task, language)}
					<li class="task" class:done={task.done_at}>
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
									{task.due_on ? m.move_due({ date: date(task.due_on) }) : m.move_due_none()}
								</span>
								{#if members.length > 1}<span>· {who(task)}</span>{/if}
							</p>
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
								{:else if hints[task.kind]}
									<p class="hint">{hints[task.kind]?.()}</p>
								{/if}
							{/if}
							{#if task.note}<p class="note">{task.note}</p>{/if}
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
									{members}
									values={backId === task.id ? backValues : null}
									errors={backId === task.id ? backErrors : null}
									submit={saveTask}
									warn={(due: string) =>
										task.kind === 'notice' && task.notice_months
											? noticeWarning(due, task.notice_months, plan.move_in_on)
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
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	<section class="card" aria-labelledby="add-title">
		<h2 id="add-title">{m.move_add_title()}</h2>
		{#if form && 'added' in form && form.added}
			<p class="success" role="status">{m.move_added({ task: form.added })}</p>
		{/if}
		<TaskForm
			{members}
			values={backId === 'new' ? backValues : null}
			errors={backId === 'new' ? backErrors : null}
		/>
	</section>

	<div class="foot">
		<p class="muted small">{m.move_reminders_note()}</p>
		<p class="muted small">{m.move_dates_note()}</p>
		<form
			method="POST"
			action="?/removePlan"
			use:enhance={confirmed(() => m.move_remove_plan_confirm(), kept())}
		>
			<button type="submit" class="danger">{m.move_remove_plan()}</button>
		</form>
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

	.change-date {
		margin-bottom: 0.75rem;
	}

	.change-date summary,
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

	.task form {
		margin: 0;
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

	.note {
		white-space: pre-line;
	}

	/* The whole 44px of touch, without moving the text around it. */
	.back .tap,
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
