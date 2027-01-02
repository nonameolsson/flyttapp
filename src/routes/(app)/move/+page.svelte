<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { AnswerRow } from '#lib/answer-rows.ts';
	import AnswerRows from '#lib/AnswerRows.svelte';
	import { dayEntries, dayTicksKey, nextUp } from '#lib/day-screen.ts';
	import { hasKeptInspection } from '#lib/inspection.ts';
	import { freshOnReturn } from '#lib/instant/back-on-screen.ts';
	import { partName } from '#lib/invite.ts';
	import { listingName, unbroken } from '#lib/listings/labels.ts';
	import { photosSay } from '#lib/memories.ts';
	import { hasKeptLists } from '#lib/move-lists.ts';
	import { boxesEndKey, hasKeptBoxes } from '#lib/moving-boxes.ts';
	import { isEnd, type End } from '#lib/moving-day.ts';
	import { endToTick, moveStage } from '#lib/moving-stage.ts';
	import { nearDate, taskTitle, type PlanErrors } from '#lib/move-plan.ts';
	import { tabSeen } from '#lib/move-plan/tab-seen.svelte.ts';
	import MovePlan from '#lib/move-plan/MovePlan.svelte';
	import PlanForm from '#lib/move-plan/PlanForm.svelte';
	import { kept, refocus } from '#lib/optimistic/optimistic.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ProgressBar from '#lib/ProgressBar.svelte';
	import { daysBetween, todayIn } from '#lib/queues.ts';
	import type { PageProps, Snapshot } from './$types';

	/**
	 * Flytten (spec 7.19): the next few tasks of the plan, which unfold to all of
	 * it, then a row with an answer for each other part of the move. A new part is
	 * a row that comes when it is needed, at most six at a time, never a block of
	 * its own.
	 */
	let { data, form }: PageProps = $props();

	const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

	const id = $derived(data.listing.id);
	const boxesUrl = $derived(resolve('/(app)/listings/[id]/move/boxes', { id }));
	const dayUrl = $derived(resolve('/(app)/listings/[id]/move/day', { id }));
	const inspectionUrl = $derived(resolve('/(app)/listings/[id]/move/inspection', { id }));

	const language = $derived(getLocale());
	const date = (day: string) => unbroken(nearDate(day, data.today, language));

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
	let unsentLists = $state(false);
	let unsentDay = $state(false);
	/** The home this phone last ticked boxes for. */
	let lastEnd = $state<End | null>(null);
	onMount(() => {
		tabSeen.opened(data.userId, id);
		try {
			unsentBoxes = hasKeptBoxes(localStorage, data.userId, id);
			const end = localStorage.getItem(boxesEndKey(data.userId, id));
			if (isEnd(end)) lastEnd = end;
			unsentDay = localStorage.getItem(dayTicksKey(data.userId, id)) !== null;
			unsentLists = hasKeptLists(localStorage, data.userId, id);
			unsentInspection = hasKeptInspection(localStorage, data.userId, id);
		} catch {
			// Storage off: nothing was kept.
		}
		return freshOnReturn();
	});

	// The app opened here by itself: said once, and not again on the way back.
	let openedHere = $state(false);
	afterNavigate(({ to }) => {
		const params = to?.url.searchParams;
		if (!params?.has('opened') && !params?.has('new')) return;
		if (params.has('opened')) openedHere = true;
		// "Make a moving plan" was tapped on the home's page.
		else making = true;
		void replaceState(resolve('/(app)/move'), page.state);
	});

	/** The answer being sent, which its button says from the tap. */
	let answering = $state('');
	const answered: SubmitFunction = (input) => {
		answering = String(input.submitter?.getAttribute('value'));
		const pressed = input.submitter;
		return kept({
			settled: () => {
				answering = '';
				// It was off meanwhile, which took the focus from it.
				void refocus(() => pressed);
			},
			// To what stands there now: the answer, or the question again.
			after: () =>
				void refocus(
					() =>
						document.getElementById('search-answer') ??
						document.getElementById('search-title') ??
						document.getElementById('search-error')
				)
		})(input);
	};

	/** The form for a plan, in place of the offer of one. */
	let making = $state(false);
	const planErrors = $derived<PlanErrors>((form && 'planErrors' in form && form.planErrors) || {});
	const planValues = $derived(form && 'planValues' in form ? (form.planValues ?? null) : null);
	/** The signed-in member first. */
	const members = $derived(
		[...data.members]
			.sort((a, b) => Number(b.id === data.userId) - Number(a.id === data.userId))
			.map(({ id, display_name, email }) => ({ id, name: display_name || email }))
	);

	function startPlan() {
		making = true;
		void refocus(() => document.getElementById('new-plan'));
	}

	/** All of the plan shows; as it was when the member steps back to the page. */
	let planOpen = $state(false);
	export const snapshot: Snapshot<boolean> = {
		capture: () => planOpen,
		restore: (open) => (planOpen = open)
	};

	/** From the evening before the move the boxes come first, and the plan under them. */
	let stage = $derived(
		data.plan ? moveStage(data.moveInOn, data.today, data.boxes, data.daySpan ?? undefined) : null
	);
	/** What is next by the clock, so that the card answers before it is opened. */
	let upNext = $derived.by(() => {
		if (!data.plan || stage !== 'day') return '';
		const now = new Date();
		const time = new Intl.DateTimeFormat('en-GB', {
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: data.timeZone
		}).format(now);
		const { next } = nextUp(
			dayEntries({ moveOn: data.plan.move_in_on, tasks: data.plan.tasks, parts: data.parts }),
			todayIn(data.timeZone, now),
			time
		);
		if (!next?.entry.from || next.state === 'late' || next.entry.day !== data.today) return '';
		const { entry, state } = next;
		const what = entry.task
			? taskTitle(entry.task, language, {
					me: data.userId,
					names: Object.fromEntries(members.map(({ id, name }) => [id, name]))
				})
			: partName(entry.part, language);
		const words = { time: entry.from!, what };
		return state === 'now' ? m.move_tab_day_now(words) : m.move_tab_day_then(words);
	});
	/** Not on top of moving day: the question waits until they are in. */
	let askSearch = $derived(data.askSearch && stage !== 'eve' && stage !== 'day' && !making);
	let stageUrl = $derived(
		stage === 'day' && data.boxes
			? `${boxesUrl}?day=${endToTick(data.boxes, lastEnd)}`
			: stage === 'unpack'
				? `${boxesUrl}?unpack`
				: boxesUrl
	);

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

	/** What to buy, get rid of and who to tell; straight to the list that has something left. */
	let lists = $derived.by((): AnswerRow | null => {
		if (!data.plan) return null;
		const url = resolve('/(app)/listings/[id]/move/lists', { id });
		const row = { href: url, label: m.lists_title(), icon: 'bag' as const };
		if (unsentLists) return { ...row, answer: m.move_tab_unsent(), late: true };
		if (!data.lists) return { ...row, answer: '' };
		const { buy, part, tell, total } = data.lists;
		if (total === 0) return { ...row, answer: m.move_tab_lists_none() };
		if (buy + part + tell === 0) return { ...row, answer: m.move_tab_lists_done() };
		return {
			...row,
			href: buy > 0 ? url : `${url}?list=${part > 0 ? 'part' : 'tell'}`,
			answer: [
				buy > 0 && m.move_tab_lists_buy({ count: buy }),
				part > 0 && m.move_tab_lists_part({ count: part }),
				tell > 0 && m.move_tab_lists_tell({ count: tell })
			]
				.filter(Boolean)
				.join(' · ')
		};
	});

	/** What is not saved goes away by itself: said when the day is near, red at the very end. */
	function photosAnswer({ goes, share, ...counts }: NonNullable<typeof data.photos>) {
		const answer = [
			photosSay(counts),
			share?.what === 'make' && m.recap_answer_make(),
			share?.what === 'ends' && m.recap_answer_ends({ date: date(share.on) })
		]
			.filter(Boolean)
			.join(' · ');
		if (!goes) return { answer };
		const until = m.memories_row_until({ date: date(goes.on) });
		return goes.late ? { answer, alert: until } : { answer: `${answer} · ${until}` };
	}

	/** Who comes and helps, from the day there is a plan until the move is well over. */
	let helpers = $derived.by((): AnswerRow | null => {
		if (data.photos)
			return {
				href: resolve('/(app)/listings/[id]/move/memories', { id }),
				label: m.memories_title(),
				icon: 'photo' as const,
				...photosAnswer(data.photos)
			};
		if (!data.helpers) return null;
		const row = {
			href: resolve('/(app)/listings/[id]/move/helpers', { id }),
			label: m.helpers_title(),
			icon: 'helper' as const
		};
		const { coming, waiting, unsure, until, early, open, empty } = data.helpers;
		return {
			...row,
			answer: !empty
				? [
						coming > 0
							? m.move_tab_helpers_coming({ count: coming })
							: m.move_tab_helpers_coming_none(),
						waiting > 0 && m.move_tab_helpers_waiting({ count: waiting }),
						unsure > 0 && m.move_tab_helpers_unsure({ count: unsure }),
						!open && waiting > 0 && m.move_tab_helpers_closed()
					]
						.filter(Boolean)
						.join(' · ')
				: open
					? m.move_tab_helpers_open()
					: until
						? m.move_tab_helpers_until({ date: date(until) })
						: m.move_tab_helpers_none(),
			alert: early ? m.move_tab_helpers_early() : ''
		};
	});

	/** From the day they move in, and as the record of the home after that. */
	let inspection = $derived.by((): AnswerRow | null => {
		const row = { href: inspectionUrl, label: m.inspection_title(), icon: 'key' as const };
		const ticked = (data.plan?.tasks ?? []).some((task) => task.kind === 'photos' && task.done_at);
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
			boxes,
			lists,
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

{#if openedHere}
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
	<!-- On the day, and the evening before, the card below leads there. -->
	{#if data.plan && stage !== 'eve' && stage !== 'day' && !movedIn}
		<p class="to-day">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in `dayUrl` -->
			<a class="tap" href={dayUrl}>{m.day_link()} →</a>
		</p>
	{/if}
{/if}

<!-- Both texts hold the width, so that the buttons stay where they are. -->
{#snippet label(busy: boolean, text: string)}
	<span class="label">
		<span class:off={busy}>{text}</span>
		<span class:off={!busy}>{m.household_saving()}</span>
	</span>
{/snippet}

{#snippet searchError()}
	{#if form && 'searchError' in form}
		<p class="error" role="alert" id="search-error" tabindex="-1">{m.error_generic()}</p>
	{/if}
{/snippet}

{#snippet search()}
	{#if !askSearch}{@render searchError()}{/if}
	{#if form && 'searchOver' in form && !askSearch}
		<div class="answer" role="status" id="search-answer" tabindex="-1">
			<p class="success">{form.searchOver ? m.move_search_off() : m.move_search_on()}</p>
			{#if form.searchOver}
				<form method="POST" action="?/search" use:enhance={answered}>
					<input type="hidden" name="listing" value={id} />
					<button type="submit" name="over" value="undo" class="link" disabled={!!answering}>
						{m.feed_undo()}
					</button>
				</form>
			{/if}
		</div>
	{/if}
	{#if askSearch}
		<section class="card next" aria-labelledby="search-title">
			{#if !data.plan}<p class="box-label">{m.move_offer_title()}</p>{/if}
			<h2 id="search-title" tabindex="-1">{m.move_search_title()}</h2>
			{@render searchError()}
			<p>{m.move_search_body()}</p>
			<!-- Alike: only the member knows which is theirs. -->
			<form method="POST" action="?/search" use:enhance={answered} class="ways">
				<input type="hidden" name="listing" value={id} />
				<button
					type="submit"
					name="over"
					value="yes"
					class="secondary"
					disabled={!!answering}
					aria-busy={answering === 'yes'}
				>
					{@render label(answering === 'yes', m.move_search_yes())}
				</button>
				<button
					type="submit"
					name="over"
					value="no"
					class="secondary"
					disabled={!!answering}
					aria-busy={answering === 'no'}
				>
					{@render label(answering === 'no', m.move_search_no())}
				</button>
			</form>
		</section>
	{/if}
{/snippet}

<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
<div class="move-columns">
	<div>
		{#if form && 'actionError' in form && form.actionError}
			<p class="error" role="alert">{m.error_generic()}</p>
		{/if}
		{#if !data.plan}{@render search()}{/if}
		{#if stage}
			{@const { count, out, in: inside, done } = data.boxes ?? { count: 0, out: 0, in: 0, done: 0 }}
			<section class="card next" aria-labelledby="stage-title">
				{#if stage === 'eve'}
					<p class="box-label">{m.move_tab_tomorrow()}</p>
					<h2 id="stage-title" tabindex="-1">{m.move_tab_day()}</h2>
					<p>{m.move_tab_eve_text()}</p>
				{:else if stage === 'day'}
					<p class="box-label">
						{data.daySpan && data.daySpan.first <= data.today && data.today <= data.daySpan.last
							? m.move_tab_today()
							: m.move_tab_next()}
					</p>
					<h2 id="stage-title" tabindex="-1">{m.move_tab_day()}</h2>
					{#if upNext}<p class="up-next">{upNext}</p>{/if}
					{#if count > 0}
						<ProgressBar done={inside} total={count} />
						<p>
							{out < count
								? m.move_tab_day_text({ done: inside, count, left: count - out })
								: m.move_tab_day_text_out({ done: inside, count })}
						</p>
					{:else}
						<p>{m.move_tab_day_text_none()}</p>
					{/if}
				{:else}
					<p class="box-label">{m.move_tab_next()}</p>
					<h2 id="stage-title" tabindex="-1">{m.boxes_unpack_title()}</h2>
					<ProgressBar {done} total={count} />
					<p>{m.boxes_unpack_so_far({ done, count })}</p>
				{/if}
				{#if stage !== 'unpack' && unsentDay}<p class="late">{m.move_tab_unsent()}</p>{/if}
				<p class="ways">
					{#if stage === 'unpack'}
						<a class="button" href={stageUrl}>{m.boxes_unpack_title()}</a>
					{:else}
						<a class="button" href={dayUrl}>{m.day_open()}</a>
						{#if stage === 'day' && count > 0}
							<a class="button secondary" href={stageUrl}>{m.boxes_day_title()}</a>
						{/if}
					{/if}
				</p>
			</section>
		{/if}
		{#if data.plan}
			<MovePlan
				data={{
					listing: data.listing,
					plan: data.plan,
					members: data.members,
					userId: data.userId,
					today: data.today,
					timeZone: data.timeZone,
					signed: true,
					inspected: data.inspection !== null,
					boxCount: data.boxes?.count ?? 0,
					boxesLeft: data.boxes ? data.boxes.count - data.boxes.done : 0,
					furnishing: data.furnishing,
					costs: data.costs
				}}
				{form}
				inTab
				bind:open={planOpen}
			/>
			<!-- Under what is next, which may be due today. -->
			{@render search()}
		{:else if making || planValues}
			<p class="intro">{m.move_intro()}</p>
			<section class="card next" aria-labelledby="new-plan">
				<h2 id="new-plan" tabindex="-1">{m.move_create()}</h2>
				<PlanForm
					listingId={id}
					{members}
					suggested={data.freeFrom}
					values={planValues}
					errors={planErrors}
				/>
			</section>
		{:else}
			<section class="card next" aria-labelledby="next-title">
				<h2 id="next-title">{askSearch ? m.move_title() : m.move_offer_title()}</h2>
				<p>{m.move_offer_body()}</p>
				<p class="ways">
					<button type="button" onclick={startPlan}>
						{m.move_create()}
					</button>
				</p>
			</section>
		{/if}
	</div>

	<section aria-labelledby="rows-title">
		<h2 id="rows-title" class="visually-hidden">{m.move_tab_rows()}</h2>
		<AnswerRows {rows} />
	</section>
</div>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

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

	/* As close together with a form in it as without one. */
	.card.next:has(> form) {
		gap: 0.35rem;
	}

	.card.next:has(> form) > :is(h2, p) {
		margin: 0;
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

	.up-next {
		font-size: 1.2rem;
		font-weight: 700;
	}

	.to-day {
		margin: 0 0 0.75rem;
	}

	.late {
		font-weight: 700;
	}

	.intro {
		margin: 0 0 1rem;
	}

	.next h2:focus,
	.answer:focus {
		outline: none;
	}

	.answer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 1rem;
		margin-bottom: 1rem;
	}

	.label {
		display: inline-grid;
	}

	.label > span {
		grid-area: 1 / 1;
	}

	.label .off {
		visibility: hidden;
	}

	.answer p,
	.answer form {
		margin: 0;
	}

	.answer button {
		min-height: 2.75rem;
	}

	/* On the same line of text beside each other, and clear of each other when they wrap. */
	.next .ways {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.5rem 1rem;
		margin: 0.7rem 0 0;
	}

	.next :global(.bar) {
		margin-bottom: 0.35rem;
	}

	/* The plan beside the rows. */
	@media (min-width: 60rem) {
		.move-columns {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			align-items: start;
			gap: 1.5rem;
		}
	}
</style>
