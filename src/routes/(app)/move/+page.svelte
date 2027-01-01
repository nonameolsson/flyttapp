<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { AnswerRow } from '#lib/answer-rows.ts';
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { hasKeptInspection } from '#lib/inspection.ts';
	import { freshOnReturn } from '#lib/instant/back-on-screen.ts';
	import { listingName, unbroken } from '#lib/listings/labels.ts';
	import { boxesEndKey, hasKeptBoxes } from '#lib/moving-boxes.ts';
	import { isEnd, type End } from '#lib/moving-day.ts';
	import { endToTick, moveStage } from '#lib/moving-stage.ts';
	import { planSlip, type SlipTask } from '#lib/move-next.ts';
	import { groupOf, nearDate, taskTitle } from '#lib/move-plan.ts';
	import { tabSeen } from '#lib/move-plan/tab-seen.svelte.ts';
	import TickSlip from '#lib/move-plan/TickSlip.svelte';
	import { kept, Optimistic, refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ProgressBar from '#lib/ProgressBar.svelte';
	import { daysBetween } from '#lib/queues.ts';
	import type { PageProps } from './$types';

	/**
	 * Flytten (spec 7.19): the one thing that is next, then a row with an answer
	 * for each part of the move. A new part is a row that comes when it is
	 * needed, at most six at a time, never a block of its own.
	 */
	let { data, form }: PageProps = $props();

	const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

	const id = $derived(data.listing.id);
	const planUrl = $derived(resolve('/(app)/listings/[id]/move', { id }));
	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id }));
	const inspectionUrl = $derived(resolve('/(app)/listings/[id]/move/inspection', { id }));

	const language = $derived(getLocale());
	const date = (day: string) => unbroken(nearDate(day, data.today, language));

	// A tick shows at the tap, with the task after it, and is saved in the background.
	const changes = new Optimistic<SlipTask>();
	const tasks = $derived((data.plan?.tasks ?? []).map((task) => changes.over(task.id, task)));
	const plan = $derived(
		data.plan &&
			planSlip({ move_in_on: data.plan.move_in_on, move_task: tasks }, data.listing, {
				today: data.today,
				language,
				reader: { me: data.userId, names: data.names }
			})
	);

	/** "Om 14 dagar", "I morgon", "För 3 dagar sedan": what the page is opened for. */
	let day = $derived(data.moveInOn ?? data.freeFrom);
	let away = $derived(
		day &&
			capital(
				new Intl.RelativeTimeFormat(language === 'sv' ? 'sv-SE' : 'en-GB', {
					numeric: 'auto'
				}).format(daysBetween(data.today, day), 'day')
			)
	);
	let movedIn = $derived(data.moveInOn !== null && data.moveInOn <= data.today);

	/** What was written without a connection waits until its page is opened again. */
	let unsentBoxes = $state(false);
	let unsentInspection = $state(false);
	/** The home this phone last ticked boxes for. */
	let lastEnd = $state<End | null>(null);
	onMount(() => {
		tabSeen.opened(data.userId, id);
		try {
			unsentBoxes = hasKeptBoxes(localStorage, data.userId, id);
			const end = localStorage.getItem(boxesEndKey(data.userId, id));
			if (isEnd(end)) lastEnd = end;
			unsentInspection = hasKeptInspection(localStorage, data.userId, id);
		} catch {
			// Storage off: nothing was kept.
		}
		return freshOnReturn();
	});

	// The app opened here by itself: said once, and not again on the way back.
	let openedHere = $state(false);
	afterNavigate(({ to }) => {
		if (!to?.url.searchParams.has('opened')) return;
		openedHere = true;
		void replaceState(resolve('/(app)/move'), page.state);
	});

	let next = $derived(plan?.next ?? null);
	let nextLabel = $derived(
		!next?.who
			? m.move_tab_next()
			: next.who.you
				? m.move_tab_next_you()
				: m.move_tab_next_other({ name: next.who.name })
	);
	/** Where the next task is done, when that is a page of its own. */
	let nextPage = $derived.by(() => {
		switch (next?.kind) {
			case 'photos':
				return { href: inspectionUrl, label: m.move_tab_open_inspection() };
			case 'packing':
				return { href: boxesUrl, label: m.move_tab_open_boxes() };
			case 'boxes':
				return { href: `${boxesUrl}?unpack`, label: m.move_tab_open_boxes() };
			default:
				return null;
		}
	});
	const dueToday = $derived(!!next && !next.asap && next.due_on === data.today);
	let due = $derived.by(() => {
		if (!next?.due_on) return null;
		if (next.late) return m.move_tab_due_late({ date: date(next.due_on) });
		if (next.asap)
			return !next.who
				? m.move_due_asap()
				: next.who.you
					? m.move_tab_asap_you()
					: m.move_tab_asap_other();
		if (dueToday) return m.move_tab_due_today();
		if (daysBetween(data.today, next.due_on) === 1) return m.move_tab_due_tomorrow();
		return m.move_due({ date: date(next.due_on) });
	});
	/** The question after the move waits for what is late or has to be done today. */
	let askSearch = $derived(data.askSearch && !next?.late && !dueToday);

	/** What was just ticked, in a slip with its undo. */
	let notice = $state<{ text: string; undo: SlipTask | null } | null>(null);

	function tick(id: string, title: string, done: boolean): SubmitFunction {
		return (input) => {
			// The next task takes this one's place under the finger.
			if (sameTap()) return input.cancel();
			const task = tasks.find((one) => one.id === id);
			const answer = changes.submit({
				key: id,
				change: () => (t) => ({ ...t, done_at: done ? new Date().toISOString() : null }),
				onstart: () =>
					(notice =
						done && task
							? { text: m.move_ticked({ task: title }), undo: task }
							: { text: m.move_unticked({ task: title }), undo: null }),
				onfailed: () => (notice = null)
			})(input);
			void refocus(() => document.getElementById('next-title'));
			return answer;
		};
	}
	const undoTick: SubmitFunction = (input) => {
		if (!notice?.undo) return input.cancel();
		const { undo } = notice;
		const title = taskTitle(undo, language, { me: data.userId, names: data.names });
		return tick(undo.id, title, false)(input);
	};
	const answerSearch = kept({
		after: () => void refocus(() => document.getElementById('search-answer'))
	});

	/** Late tasks that are the reader's to do, and those that are the other member's. */
	let late = $derived.by(() => {
		if (!data.plan) return '';
		const { move_in_on } = data.plan;
		const all = tasks.filter((task) => groupOf(task, move_in_on, data.today) === 'late');
		const theirs = all.filter((task) => task.assignee_id && task.assignee_id !== data.userId);
		const mine = all.length - theirs.length;
		const name = data.names[theirs[0]?.assignee_id ?? ''] ?? m.member_unknown();
		return [
			mine > 0 ? m.move_slip_late({ count: mine }) : '',
			theirs.length > 0 ? m.move_tab_late_other({ name, count: theirs.length }) : ''
		]
			.filter(Boolean)
			.join(' · ');
	});

	/** From the evening before the move the boxes come first, and the plan's next thing under them. */
	let stage = $derived(data.plan ? moveStage(data.moveInOn, data.today, data.boxes) : null);
	let stageUrl = $derived(
		stage === 'day' && data.boxes
			? `${boxesUrl}?day=${endToTick(data.boxes, lastEnd)}`
			: stage === 'unpack'
				? `${boxesUrl}?unpack`
				: boxesUrl
	);

	/** The boxes have the card's own button then, so the line leads to the task in the plan. */
	let alsoUrl = $derived(next?.kind === 'photos' ? inspectionUrl : `${planUrl}#task-${next?.id}`);

	let boxes = $derived.by((): AnswerRow | null => {
		if (!data.plan) return null;
		const row = { href: stageUrl, label: m.boxes_title(), icon: 'boxes' as const };
		if (unsentBoxes) return { ...row, answer: m.move_tab_unsent(), late: true };
		if (!data.boxes) return { ...row, answer: '' };
		const { count, out, in: inside, done } = data.boxes;
		const left = count - done;
		if (count === 0) return { ...row, answer: m.move_tab_boxes_none() };
		if (left === 0) return { ...row, answer: m.move_tab_boxes_done() };
		if (done > 0)
			return {
				...row,
				figures: true,
				href: `${boxesUrl}?unpack`,
				answer: left === 1 ? m.move_tab_boxes_left_one() : m.move_tab_boxes_left({ count: left })
			};
		// From the day they move, straight to what is ticked there and then.
		if (inside > 0)
			return {
				...row,
				figures: true,
				href: stage ? stageUrl : `${boxesUrl}${inside === count ? '?unpack' : '?day=in'}`,
				answer: m.move_tab_boxes_in({ done: inside, count })
			};
		if (out > 0)
			return {
				...row,
				figures: true,
				href: stage ? stageUrl : `${boxesUrl}?day=${out === count ? 'in' : 'out'}`,
				answer: m.move_tab_boxes_out({ done: out, count })
			};
		const href = stage ? stageUrl : movedIn ? `${boxesUrl}?day=out` : boxesUrl;
		return {
			...row,
			href,
			figures: true,
			answer: count === 1 ? m.move_tab_boxes_one() : m.move_tab_boxes({ count })
		};
	});

	/** When those who carry soon need it, and for as long as a link works. */
	let helpers = $derived.by((): AnswerRow | null => {
		if (!data.helpers) return null;
		const row = {
			href: resolve('/(app)/listings/[id]/move/helpers', { id }),
			label: m.helpers_title(),
			icon: 'link' as const
		};
		if (data.helpers === 'suggest') return { ...row, answer: m.move_tab_helpers_none() };
		const { until, early } = data.helpers;
		return {
			...row,
			answer: m.move_tab_helpers_until({ date: date(until) }),
			alert: early ? m.move_tab_helpers_early() : ''
		};
	});

	/** From the day they move in, and as the record of the home after that. */
	let inspection = $derived.by((): AnswerRow | null => {
		const row = { href: inspectionUrl, label: m.inspection_title(), icon: 'key' as const };
		const ticked = tasks.some((task) => task.kind === 'photos' && task.done_at);
		if (!data.inspection) {
			// Ticked without one: they have said it is done in some other way.
			if (!data.plan || !movedIn || ticked) return null;
			return {
				...row,
				answer:
					data.moveInOn === data.today
						? m.move_tab_inspection_today()
						: m.move_tab_inspection_missing()
			};
		}
		if (unsentInspection) return { ...row, answer: m.move_tab_unsent(), late: true };
		const { on, checked, total } = data.inspection;
		return ticked || (total > 0 && checked === total)
			? { ...row, answer: m.move_tab_inspection_done({ date: date(on) }) }
			: { ...row, answer: m.move_tab_inspection_started({ checked, total }) };
	});

	let rows = $derived(
		[
			plan && {
				href: planUrl,
				label: m.move_title(),
				icon: 'calendar' as const,
				answer: m.move_progress({ done: plan.done, total: plan.total }),
				figures: true,
				alert: late
			},
			boxes,
			helpers,
			// Only for a home whose floor plan has a scale.
			data.furnishing.state !== 'none' && {
				href: resolve('/(app)/listings/[id]/furniture', { id }),
				label: m.fit_title(),
				icon: 'sofa' as const,
				answer:
					data.furnishing.state === 'empty'
						? m.move_furnishing_empty()
						: data.furnishing.unplaced === 1
							? m.move_tab_furniture_left_one()
							: data.furnishing.unplaced > 1
								? m.move_tab_furniture_left({ count: data.furnishing.unplaced })
								: m.move_tab_furniture_ready()
			},
			inspection,
			{
				href: resolve('/(app)/listings/[id]', { id }),
				label: m.move_tab_home(),
				icon: 'home' as const,
				answer: listingName(data.listing)
			}
		].filter((row): row is AnswerRow => Boolean(row))
	);
</script>

<svelte:head>
	<title>{m.nav_move()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header"><h1>{m.nav_move()}</h1></div>

{#if openedHere && dueToday}
	<p class="muted small opened-here">{m.ongoing_opened_today()}</p>
{/if}

{#if day}
	<p class="day">
		<strong class="away">{away}</strong>
		<span>
			{data.moveInOn
				? m.move_in_on_day({ date: date(day) })
				: m.move_tab_free_from({ date: date(day) })}
		</span>
	</p>
{/if}

<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
<div class="move-columns">
	<div>
		{#if form && 'searchOver' in form && !askSearch}
			<p class="success" role="status" id="search-answer" tabindex="-1">
				{form.searchOver ? m.move_search_off() : m.move_search_on()}
			</p>
		{/if}
		{#if !plan}
			<section class="card next" aria-labelledby="next-title">
				<h2 id="next-title">{m.move_offer_title()}</h2>
				<p>{m.move_offer_body()}</p>
				<p class="ways"><a class="button" href={planUrl}>{m.move_create()}</a></p>
			</section>
		{:else if askSearch}
			<section class="card next" aria-labelledby="next-title">
				<h2 id="next-title">{m.move_search_title()}</h2>
				<p>{m.move_search_body()}</p>
				<form method="POST" action="?/search" use:enhance={answerSearch} class="ways">
					<input type="hidden" name="plan" value={data.plan?.id} />
					<button type="submit" name="over" value="yes">{m.move_search_yes()}</button>
					<button type="submit" name="over" value="no" class="secondary">
						{m.move_search_no()}
					</button>
				</form>
			</section>
		{:else if stage && data.boxes}
			{@const { count, out, in: inside, done } = data.boxes}
			<section class="card next" aria-labelledby="next-title">
				{#if stage === 'eve'}
					<p class="box-label">{m.move_tab_tomorrow()}</p>
					<h2 id="next-title" tabindex="-1">{m.move_tab_day()}</h2>
					<p>{m.move_tab_eve_text()}</p>
				{:else if stage === 'day'}
					<p class="box-label">
						{data.moveInOn === data.today ? m.move_tab_today() : m.move_tab_next()}
					</p>
					<h2 id="next-title" tabindex="-1">{m.move_tab_day()}</h2>
					<ProgressBar done={inside} total={count} />
					<p>
						{out < count
							? m.move_tab_day_text({ done: inside, count, left: count - out })
							: m.move_tab_day_text_out({ done: inside, count })}
					</p>
				{:else}
					<p class="box-label">{m.move_tab_next()}</p>
					<h2 id="next-title" tabindex="-1">{m.boxes_unpack_title()}</h2>
					<ProgressBar {done} total={count} />
					<p>{m.boxes_unpack_so_far({ done, count })}</p>
				{/if}
				<a class="button" href={stageUrl}>
					{stage === 'eve'
						? m.move_tab_open_boxes()
						: stage === 'day'
							? m.boxes_day_title()
							: m.boxes_unpack_title()}
				</a>
				{#if next}
					<p class="also">
						{m.move_tab_also()}
						<a class="tap" href={alsoUrl}>{next.title}</a>
						{#if next.late}<span class="late">{due}</span>{/if}
					</p>
				{/if}
			</section>
		{:else if next}
			{@const { id: taskId, title } = next}
			<section class="card next" aria-labelledby="next-title">
				<p class="box-label">{nextLabel}</p>
				<h2 id="next-title" tabindex="-1">{title}</h2>
				{#if due}
					<p class:late={next.late} class:today={dueToday}>{due}</p>
				{/if}
				<div class="ways">
					{#if nextPage}<a class="button" href={nextPage.href}>{nextPage.label}</a>{/if}
					<form
						method="POST"
						action="?/done"
						use:enhance={(input) => tick(taskId, title, true)(input)}
					>
						<input type="hidden" name="id" value={taskId} />
						<input type="hidden" name="done" value="yes" />
						<button type="submit" class:secondary={nextPage}>
							{m.move_tab_mark_done()}<span class="visually-hidden">: {title}</span>
						</button>
					</form>
					{#if !nextPage}
						<a class="in-plan" href="{planUrl}#task-{taskId}">{m.move_tab_in_plan()}</a>
					{/if}
				</div>
			</section>
		{:else if plan.total > 0}
			{@const left = data.boxes ? data.boxes.count - data.boxes.done : 0}
			<section class="card next finished" aria-labelledby="next-title">
				<span class="stamp good">{m.move_tab_done_stamp()}</span>
				<h2 id="next-title" tabindex="-1">
					{left > 0 ? m.move_tab_plan_done() : m.move_all_done()}
				</h2>
			</section>
		{/if}
	</div>

	<section aria-labelledby="rows-title">
		<h2 id="rows-title" class="visually-hidden">{m.move_tab_rows()}</h2>
		<AnswerRows {rows} />
	</section>
</div>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<TickSlip bind:notice submit={undoTick} />

<style>
	.opened-here {
		margin: 0 0 0.75rem;
	}

	.day {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.75rem;
		margin: 0 0 0.75rem;
	}

	.away {
		font-family: var(--font-carbon);
		font-size: 1.35rem;
		color: var(--color-carbon);
	}

	.next {
		margin-bottom: 1.5rem;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.next h2,
	.next p {
		margin: 0 0 0.35rem;
	}

	.next h2 {
		line-height: 1.2;
	}

	.next h2:focus {
		outline: none;
	}

	/* On the same line of text beside each other, and clear of each other when they wrap. */
	.next .ways {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.5rem 1rem;
		margin: 0.7rem 0 0;
	}

	.ways form {
		margin: 0;
	}

	.next :global(.bar) {
		margin-bottom: 0.35rem;
	}

	.next .also {
		margin: 0.6rem 0 0;
	}

	.in-plan {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.today {
		font-weight: 700;
	}

	.late {
		color: var(--color-error);
		font-weight: 700;
	}

	.finished {
		display: grid;
		justify-items: start;
		gap: 0.75rem;
	}

	.finished h2 {
		margin: 0;
	}

	/* What is next beside the rows, as wide as the plan one tap away. */
	@media (min-width: 60rem) {
		.move-columns {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			align-items: start;
			gap: 1.5rem;
		}
	}
</style>
