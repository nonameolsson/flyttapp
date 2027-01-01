<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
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
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ProgressBar from '#lib/ProgressBar.svelte';
	import { daysBetween, formatQueueDate } from '#lib/queues.ts';
	import type { PageProps } from './$types';

	/**
	 * Flytten (spec 7.19): the one thing that is next, then a row with an answer
	 * for each part of the move. A new part is a row that comes when it is
	 * needed, at most six at a time, never a block of its own.
	 */
	let { data }: PageProps = $props();

	const id = $derived(data.listing.id);
	const planUrl = $derived(resolve('/(app)/listings/[id]/move', { id }));
	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id }));
	const inspectionUrl = $derived(resolve('/(app)/listings/[id]/move/inspection', { id }));

	const date = (day: string) => unbroken(formatQueueDate(day, getLocale()));

	/** "om 14 dagar", "i morgon", "för 3 dagar sedan". */
	let day = $derived(data.moveInOn ?? data.freeFrom);
	let away = $derived(
		day &&
			new Intl.RelativeTimeFormat(getLocale() === 'sv' ? 'sv-SE' : 'en-GB', {
				numeric: 'auto'
			}).format(daysBetween(data.today, day), 'day')
	);
	let movedIn = $derived(data.moveInOn !== null && data.moveInOn <= data.today);

	/** What was written without a connection waits until its page is opened again. */
	let unsentBoxes = $state(false);
	let unsentInspection = $state(false);
	/** The home this phone last ticked boxes for. */
	let lastEnd = $state<End | null>(null);
	onMount(() => {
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

	let next = $derived(data.plan?.next ?? null);
	let nextLabel = $derived(
		!next?.who
			? m.move_tab_next()
			: next.who.you
				? m.move_tab_next_you()
				: m.move_tab_next_other({ name: next.who.name })
	);
	/**
	 * Where the next task is done: its own page, or its place in the plan. It is
	 * ticked in the plan, so that is always one tap away.
	 */
	let inPlan = $derived(`${planUrl}#task-${next?.id}`);
	let nextStep = $derived.by(() => {
		if (!next) return null;
		if (next.kind === 'photos') return { href: inspectionUrl, label: m.move_tab_open_inspection() };
		if (next.kind === 'packing') return { href: boxesUrl, label: m.move_tab_open_boxes() };
		if (next.kind === 'boxes')
			return { href: `${boxesUrl}?unpack`, label: m.move_tab_open_boxes() };
		return { href: inPlan, label: m.move_tab_show_task() };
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

	let boxes = $derived.by((): AnswerRow | null => {
		if (!data.plan) return null;
		const row = { href: stageUrl, label: m.boxes_title() };
		if (unsentBoxes) return { ...row, answer: m.move_tab_unsent(), late: true };
		if (!data.boxes) return { ...row, answer: '' };
		const { count, in: inside, done } = data.boxes;
		const left = count - done;
		if (count === 0) return { ...row, answer: m.move_tab_boxes_none() };
		if (left === 0) return { ...row, answer: m.move_tab_boxes_done() };
		if (done > 0)
			return {
				...row,
				href: `${boxesUrl}?unpack`,
				answer: left === 1 ? m.move_tab_boxes_left_one() : m.move_tab_boxes_left({ count: left })
			};
		if (inside > 0) return { ...row, answer: m.move_tab_boxes_in({ done: inside, count }) };
		return { ...row, answer: count === 1 ? m.move_tab_boxes_one() : m.move_tab_boxes({ count }) };
	});

	let rows = $derived(
		[
			data.plan && {
				href: planUrl,
				label: m.move_title(),
				answer: [
					m.move_progress({ done: data.plan.done, total: data.plan.total }),
					data.plan.late > 0 ? m.move_slip_late({ count: data.plan.late }) : ''
				]
					.filter(Boolean)
					.join(' · '),
				late: data.plan.late > 0
			},
			boxes,
			// Only for a home whose floor plan has a scale.
			data.furnishing.state !== 'none' && {
				href: resolve('/(app)/listings/[id]/furniture', { id }),
				label: m.move_tab_furniture(),
				answer:
					data.furnishing.state === 'empty'
						? m.move_furnishing_empty()
						: data.furnishing.unplaced === 1
							? m.move_tab_furniture_left_one()
							: data.furnishing.unplaced > 1
								? m.move_tab_furniture_left({ count: data.furnishing.unplaced })
								: m.move_tab_furniture_ready()
			},
			// From the day they move in, and as the record of the home after that.
			(data.inspected || (data.plan && movedIn)) && {
				href: inspectionUrl,
				label: m.move_tab_inspection(),
				answer: unsentInspection
					? m.move_tab_unsent()
					: data.inspectedOn
						? m.move_tab_inspection_done({ date: date(data.inspectedOn) })
						: m.move_tab_inspection_open(),
				late: unsentInspection
			},
			{
				href: resolve('/(app)/listings/[id]', { id }),
				label: m.move_tab_home(),
				answer: listingName(data.listing)
			}
		].filter((row): row is AnswerRow => Boolean(row))
	);
</script>

<svelte:head>
	<title>{m.nav_move()} · {m.app_name()}</title>
</svelte:head>

<div class="feed-header"><h1>{m.nav_move()}</h1></div>

{#if openedHere && next?.due_on && next.due_on <= data.today}
	<p class="muted small opened-here">{m.ongoing_opened_today()}</p>
{/if}

{#if day}
	<p class="day">
		<strong>
			{data.moveInOn
				? m.move_in_on_day({ date: date(day) })
				: m.move_tab_free_from({ date: date(day) })}
		</strong>
		<span class="away">{away}</span>
	</p>
{/if}

<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
{#if !data.plan}
	<section class="card next" aria-labelledby="next-title">
		<h2 id="next-title">{m.move_offer_title()}</h2>
		<p>{m.move_offer_body()}</p>
		<a class="button" href={planUrl}>{m.move_create()}</a>
	</section>
{:else if data.askSearch}
	<section class="card next" aria-labelledby="next-title">
		<h2 id="next-title">{m.move_search_title()}</h2>
		<p>{m.move_search_body()}</p>
		<a class="button" href="{planUrl}#search-title">{m.move_answer()}</a>
	</section>
{:else if stage && data.boxes}
	{@const { count, out, in: inside, done } = data.boxes}
	<section class="card next" aria-labelledby="next-title">
		{#if stage === 'eve'}
			<p class="box-label">{m.move_tab_tomorrow()}</p>
			<h2 id="next-title">{m.move_tab_day()}</h2>
			<p>{m.move_tab_eve_text()}</p>
		{:else if stage === 'day'}
			<p class="box-label">
				{data.moveInOn === data.today ? m.move_tab_today() : m.move_tab_next()}
			</p>
			<h2 id="next-title">{m.move_tab_day()}</h2>
			<ProgressBar done={inside} total={count} />
			<p>
				{out < count
					? m.move_tab_day_text({ done: inside, count, left: count - out })
					: m.move_tab_day_text_out({ done: inside, count })}
			</p>
		{:else}
			<p class="box-label">{m.move_tab_next()}</p>
			<h2 id="next-title">{m.boxes_unpack_title()}</h2>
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
		{#if next && nextStep}
			<p class="also">
				{m.move_tab_also()}
				<a class="tap" href={nextStep.href}>{next.title}</a>
				{#if next.due_on && next.late}
					<span class="due late">{m.move_tab_due_late({ date: date(next.due_on) })}</span>
				{/if}
			</p>
		{/if}
	</section>
{:else if next && nextStep}
	<section class="card next" aria-labelledby="next-title">
		<p class="box-label">{nextLabel}</p>
		<h2 id="next-title">{next.title}</h2>
		{#if next.due_on}
			<p class="due" class:late={next.late}>
				{next.late
					? m.move_tab_due_late({ date: date(next.due_on) })
					: next.asap
						? m.move_due_asap()
						: m.move_due({ date: date(next.due_on) })}
			</p>
		{/if}
		{#if next.kind === 'packing' && data.boxes && data.boxes.count > 0}
			<p>
				{data.boxes.count === 1
					? m.move_tab_boxes_one()
					: m.move_tab_boxes({ count: data.boxes.count })}
			</p>
		{/if}
		<p class="ways">
			<a class="button" href={nextStep.href}>{nextStep.label}</a>
			{#if nextStep.href !== inPlan}
				<a class="tap" href={inPlan}>{m.move_tab_in_plan()}</a>
			{/if}
		</p>
	</section>
{:else if data.plan.total > 0 && data.plan.done === data.plan.total}
	<p class="all-done">{m.move_all_done()}</p>
{/if}

<section aria-label={m.move_tab_rows()}>
	<AnswerRows {rows} />
</section>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	.opened-here,
	.all-done {
		margin: 0 0 0.75rem;
	}

	.day {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
		margin: 0 0 0.75rem;
		font-size: 1.2rem;
	}

	.away {
		color: var(--color-muted);
	}

	.next {
		margin-bottom: 1.5rem;
		overflow-wrap: anywhere;
	}

	.next h2,
	.next p {
		margin: 0 0 0.35rem;
	}

	.next .button {
		margin-top: 0.35rem;
	}

	.next .ways {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
		margin: 0;
	}

	.next :global(.bar) {
		margin-bottom: 0.35rem;
	}

	.next .also {
		margin: 0.6rem 0 0;
	}

	.due.late {
		color: var(--color-error);
		font-weight: 700;
	}
</style>
