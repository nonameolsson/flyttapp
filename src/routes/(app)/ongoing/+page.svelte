<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate, goto, pushState, replaceState } from '$app/navigation';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { reloadPage } from '#lib/instant/instant.ts';
	import {
		COMPARE_MAX,
		COMPARE_PARAM,
		parsePickedIds,
		PICK_MAX,
		togglePicked
	} from '#lib/listings/compare.ts';
	import {
		answerState,
		formatNumber,
		formatRent,
		formatShortDate,
		formatShortDateTime,
		formatTime,
		formatUntil,
		listingName,
		offerDayText,
		statusText,
		unbroken
	} from '#lib/listings/labels.ts';
	import {
		changeStatus,
		undoTold,
		withChanges,
		type StatusTold
	} from '#lib/listings/listing-changes.ts';
	import ListingPhoto from '#lib/listings/ListingPhoto.svelte';
	import { seenHomes, sortOngoing, type OngoingHome, type Step } from '#lib/listings/ongoing.ts';
	import QueueAskSlip from '#lib/listings/QueueAskSlip.svelte';
	import { refocus, sameTap } from '#lib/optimistic/optimistic.svelte.ts';
	import { unread } from '#lib/notifications/unread.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { isViewingTime } from '#lib/viewing.ts';
	import ViewingSlip from '#lib/viewing/ViewingSlip.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** The home that Flytten is about. */
	const move = $derived(browser ? unread.move : data.move);

	let now = $state.raw(new Date());
	// The app stays open for days on a phone, and what is due depends on the day:
	// the words follow the clock, and the homes are asked for again after a while away.
	const OLD_MS = 5 * 60_000;
	let loaded = Date.now();
	$effect(() => {
		void data;
		loaded = Date.now();
	});
	onMount(() => {
		const look = () => {
			if (document.visibilityState !== 'visible') return;
			now = new Date();
			if (Date.now() - loaded < OLD_MS) return;
			loaded = Date.now();
			void reloadPage();
		};
		// Also on a computer, where the page can stay in view past midnight.
		const clock = setInterval(() => (now = new Date()), 60_000);
		document.addEventListener('visibilitychange', look);
		return () => {
			clearInterval(clock);
			document.removeEventListener('visibilitychange', look);
		};
	});
	const timeZone = $derived(data.timeZone);

	// A status just changed shows at once, before the server has answered.
	let homes = $derived(
		data.homes
			.map((home) => {
				const changed = withChanges(home);
				return changed.status === home.status
					? changed
					: { ...changed, changedAt: now.toISOString(), changedBy: data.userId };
			})
			.filter((home) => !home.notInterested)
	);
	let ongoing = $derived(sortOngoing(homes, timeZone, now));
	/** The slip at the top has the viewing that is on now, with the same button. */
	let nowOn = $derived(
		new Set(
			data.viewings.filter((v) => isViewingTime(v.viewingAt, now.getTime())).map(({ id }) => id)
		)
	);
	let todo = $derived(ongoing.todo.filter(({ home }) => !nowOn.has(home.id)));
	let seen = $derived(seenHomes(homes, now).slice(0, COMPARE_MAX));
	/** Everything that can be picked, in the order the page has it. */
	let all = $derived([
		...ongoing.todo.map(({ home }) => home),
		...ongoing.waiting,
		...ongoing.saved,
		...ongoing.signed,
		...ongoing.ended
	]);
	let toRegister = $derived(homes.filter((home) => home.byQueue && home.status === 'saved'));

	// Homes picked to compare (two or three) or to share as a list: only in the
	// address, so the way back from either keeps them, and the phone's own way
	// back or a tap on the tab leaves the picking.
	let shownParams = $derived((page.shallow?.url ?? page.url).searchParams);
	let picking = $derived(shownParams.has(COMPARE_PARAM));
	let picked = $derived(parsePickedIds(shownParams.get(COMPARE_PARAM)));
	let pickedHere = $derived(picked.filter((id) => homes.some((home) => home.id === id)));
	const pickAddress = (ids: readonly string[]) =>
		`${resolve('/(app)/ongoing')}?${COMPARE_PARAM}=${ids.join(',')}`;

	let title = $state<HTMLElement>();
	let pickButton = $state<HTMLButtonElement>();
	let wasPicking = untrack(() => picking);
	$effect(() => {
		if (picking === wasPicking) return;
		wasPicking = picking;
		if (picking) {
			scrollTo({ top: 0, behavior: 'instant' });
			title?.focus({ preventScroll: true });
		} else void refocus(() => pickButton);
	});

	function startPicking() {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in pickAddress()
		void pushState(pickAddress([]), { ...page.state, picking: true });
	}

	function pick(id: string) {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in pickAddress()
		void replaceState(pickAddress(togglePicked(pickedHere, id)), page.state);
	}

	function stopPicking() {
		if (page.state.picking) history.back();
		else void goto(resolve('/(app)/ongoing'), { replaceState: true });
	}

	// The app opened here by itself: said once, and not again on the way back.
	let openedHere = $state(false);
	/** Flytten was tapped, or an old link to it, and there is no move any more. */
	let moveGone = $state(false);
	afterNavigate(({ to }) => {
		const params = to?.url.searchParams;
		if (!params?.has('opened') && !params?.has('move-gone')) return;
		if (params.has('opened')) openedHere = true;
		else {
			moveGone = true;
			// The tab goes at once.
			void unread.refresh();
		}
		void replaceState(resolve('/(app)/ongoing'), page.state);
	});

	// A saved home marked as applied for, with the way to take it back.
	let told = $state.raw<StatusTold | null>(null);
	let held = $state(false);
	let said = $state('');
	let slipHeight = $state(0);
	$effect(() => {
		if (!told) return;
		// The slip for a failed save stands above this one (FailureSlip.svelte).
		document.documentElement.style.setProperty('--undo-slip-space', `${slipHeight + 8}px`);
		return () => document.documentElement.style.removeProperty('--undo-slip-space');
	});
	$effect(() => {
		if (!told || held) return;
		const timer = setTimeout(() => (told = null), 8000);
		return () => clearTimeout(timer);
	});
	const toldText = ({ id, name, step }: StatusTold) =>
		m.feed_status_notice({
			name,
			status: statusText(step.row.status, homes.find((home) => home.id === id)?.byQueue ?? false)
		});

	const applied = (home: OngoingHome): ReturnType<typeof changeStatus> => {
		return (input) => {
			if (sameTap()) return input.cancel();
			return changeStatus(
				{ ...home, name: listingName(home) },
				() => ({ status: 'applied', viewing_at: null, answer_by: null }),
				{
					onchanged: (change) => {
						held = false;
						told = change;
						said = toldText(change);
						void refocus(() => document.getElementById('saved-title') ?? title);
					},
					onfailed: () => {
						if (told?.id === home.id) told = null;
					}
				}
			)(input);
		};
	};

	const day = (value: string) => unbroken(formatShortDate(value, timeZone, now));

	/** When they saw it, and what they thought once both have said. */
	const seenText = (home: OngoingHome) =>
		[
			m.ongoing_seen({ date: day(home.viewingAt!) }),
			home.mean === null ? '' : m.rating_mark_mean({ mean: formatNumber(home.mean) })
		]
			.filter(Boolean)
			.join(' · ');

	/** What the step is about, in one line. */
	function stepText({ kind, home, due, today }: Step): string {
		if (kind === 'answer')
			return m.ongoing_offer({
				day: due ? offerDayText(due, timeZone, now) : m.offer_slip_no_day()
			});
		if (kind === 'when' || !due) return m.status_viewing_no_time();
		if (kind === 'viewing')
			return today
				? m.ongoing_viewing_today({ time: formatTime(due, timeZone) })
				: m.status_viewing_on({ date: unbroken(formatShortDateTime(due, timeZone, now)) });
		if (kind === 'rate' && home.otherRated && data.other)
			return `${seenText(home)} · ${m.ongoing_other_rated({ name: data.other.name })}`;
		if (kind === 'rate' || kind === 'decide') return seenText(home);
		const by = (home.byQueue ? m.ongoing_register_by : m.ongoing_apply_by)({
			date: day(due),
			when: formatUntil(due, timeZone, now) ?? ''
		});
		// They may still write to the landlord, but the ad is no longer there to read.
		return home.adGone ? `${by} · ${m.ongoing_ad_gone()}` : by;
	}

	function stepButton({ kind, home }: Step): { href: string; label: string } {
		const href = resolve('/(app)/listings/[id]', { id: home.id });
		switch (kind) {
			case 'answer':
				return { href, label: m.offer_slip_open() };
			case 'viewing':
				return {
					href: resolve('/(app)/listings/[id]/viewing', { id: home.id }),
					label: m.viewing_prepare()
				};
			case 'when':
				return { href, label: m.ongoing_add_time() };
			case 'rate':
				return { href: `${href}#rating`, label: m.ongoing_rate() };
			case 'decide':
				return { href: `${href}#rating`, label: m.ongoing_decide() };
			case 'apply':
				// To register is a link to the landlord, at the top of the home's page.
				return home.byQueue
					? { href, label: m.queue_apply_register() }
					: { href: `${href}#letter`, label: m.listing_write_to_landlord() };
		}
	}

	/** A last day is red from the day before, like on the home's own page and in Hitta. */
	const pressing = ({ kind, due, today }: Step) =>
		(kind === 'answer' || kind === 'apply') && due
			? answerState(due, timeZone, now) !== 'later'
			: today;

	/** Who did it, in a household of two. */
	const byWhom = (home: OngoingHome) =>
		!data.other
			? ''
			: home.changedBy === data.other.id
				? ` ${m.ongoing_by({ name: data.other.name })}`
				: home.changedBy === data.userId
					? ` ${m.ongoing_by_you()}`
					: '';

	const facts = (home: OngoingHome) =>
		[
			home.rent_sek === null ? null : formatRent(home.rent_sek),
			home.rooms === null ? null : m.listing_rooms({ rooms: formatNumber(home.rooms) })
		]
			.filter(Boolean)
			.join(' · ');

	/** What there is to say of a home that asks for nothing now. */
	function rowText(home: OngoingHome): string {
		const gone = home.adGone ? m.ongoing_ad_gone() : '';
		if (home.status === 'applied') {
			const date = day(home.changedAt);
			return (home.byQueue ? m.ongoing_registered : m.ongoing_applied)({ date }) + byWhom(home);
		}
		if (home.status === 'viewing_booked' && home.viewingAt)
			return `${seenText(home)} · ${m.ongoing_said_yes()}`;
		if (home.status === 'saved')
			return [
				facts(home),
				gone || (home.closes_at ? m.ongoing_closed() : ''),
				data.other && home.changedBy === data.other.id
					? m.ongoing_saved_by({ name: data.other.name })
					: ''
			]
				.filter(Boolean)
				.join(' · ');
		return statusText(home.status, home.byQueue);
	}

	let pickedText = $derived.by(() => {
		const count = pickedHere.length;
		if (count === 0) return '';
		if (count === 1) return `${m.compare_one_picked()} · ${m.compare_pick_more()}`;
		if (count >= PICK_MAX)
			return `${m.compare_picked({ count })} · ${m.compare_full({ max: PICK_MAX })}`;
		if (count > COMPARE_MAX)
			return `${m.compare_picked({ count })} · ${m.compare_too_many({ max: COMPARE_MAX })}`;
		return m.compare_picked({ count });
	});

	const pickText = (home: OngoingHome) =>
		[statusText(home.status, home.byQueue), facts(home)].filter(Boolean).join(' · ');
</script>

<svelte:head>
	<title>{picking ? m.ongoing_pick_title() : m.nav_ongoing()} · {m.app_name()}</title>
</svelte:head>

{#snippet photo(home: OngoingHome)}
	<span class="photo">
		{#if home.image}
			<ListingPhoto src={home.image} />
		{:else}
			<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
				<path d="M4 11.25 12 4.5l8 6.75M6 9.75v9.75h12V9.75M10 19.5v-5.25h4v5.25" />
			</svg>
		{/if}
	</span>
{/snippet}

{#snippet rows(homes: OngoingHome[])}
	<ul class="rows">
		{#each homes as home (home.id)}
			<li class:saved={home.status === 'saved'}>
				<a class="row" href={resolve('/(app)/listings/[id]', { id: home.id })}>
					{@render photo(home)}
					<span class="words">
						<span class="name">{listingName(home)}</span>
						<span class="line">{rowText(home)}</span>
					</span>
					{#if home.status === 'saved' && home.score !== null}
						<span class="score">
							<span aria-hidden="true">{home.score}</span>
							<span class="visually-hidden">{m.ongoing_score({ score: home.score })}</span>
						</span>
					{/if}
				</a>
				{#if home.status === 'signed' && home.id === move?.id}
					<p class="to-move">
						<a class="link" href={resolve('/(app)/move')}>{m.move_tab_see()}</a>
					</p>
				{/if}
				{#if home.status === 'saved'}
					<form method="POST" action="?/status" use:enhance={applied(home)}>
						<input type="hidden" name="id" value={home.id} />
						<input type="hidden" name="status" value="applied" />
						<button type="submit" class="link">
							{home.byQueue ? m.status_next_registered() : m.status_next_applied()}<span
								class="visually-hidden"
							>
								: {listingName(home)}
							</span>
						</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<div class="feed-header">
	<h1 tabindex="-1" bind:this={title}>
		{picking ? m.ongoing_pick_title() : m.nav_ongoing()}
	</h1>
	{#if picking}
		<!-- On a phone the bar's arrow does this. -->
		<button type="button" class="secondary pick-stop" onclick={stopPicking}>
			{m.ongoing_pick_stop()}
		</button>
	{:else if all.length > 0}
		<div class="tools">
			<a class="button secondary" href="{resolve('/(app)')}?view=saved&layout=map">
				{m.ongoing_map()}
			</a>
			<button type="button" class="secondary" bind:this={pickButton} onclick={startPicking}>
				{m.ongoing_pick()}
			</button>
		</div>
	{/if}
</div>
<p class="visually-hidden" role="status">{said}</p>

{#if picking}
	<section>
		<p class="muted">{m.ongoing_pick_hint({ max: COMPARE_MAX })}</p>
		<ul class="rows">
			{#each all as home (home.id)}
				{@const isPicked = pickedHere.includes(home.id)}
				<li>
					<label class="row pick">
						<input
							type="checkbox"
							checked={isPicked}
							disabled={!isPicked && pickedHere.length >= PICK_MAX}
							onchange={() => pick(home.id)}
						/>
						{@render photo(home)}
						<span class="words">
							<span class="name">{listingName(home)}</span>
							<span class="line">{pickText(home)}</span>
						</span>
					</label>
				</li>
			{/each}
		</ul>
	</section>
	<!-- Here before anything is picked, or a screen reader misses the first one. -->
	<p class="visually-hidden" role="status">{pickedText}</p>
	<!-- After the list, so it sticks to the bottom of the screen and never covers the last home. -->
	{#if pickedHere.length > 0}
		<div class="compare-bar">
			<span aria-hidden="true">{pickedText}</span>
			<div class="compare-bar-actions">
				<a
					class="button secondary"
					href="{resolve('/(app)/shortlists')}?ids={pickedHere.join(',')}"
				>
					{m.shortlist_share()}
				</a>
				{#if pickedHere.length >= 2 && pickedHere.length <= COMPARE_MAX}
					<a class="button" href="{resolve('/(app)/compare')}?ids={pickedHere.join(',')}">
						{m.compare_open()}
					</a>
				{/if}
			</div>
		</div>
	{/if}
{:else}
	{#if moveGone}
		<p class="warning" role="status">{m.move_tab_gone()}</p>
	{/if}
	{#if openedHere && ongoing.todo.some(({ today }) => today)}
		<p class="muted small opened-here">{m.ongoing_opened_today()}</p>
	{/if}
	<div class="slips">
		<ViewingSlip viewings={data.viewings} userId={data.userId} {timeZone} />
		<QueueAskSlip listings={toRegister} userId={data.userId} />
	</div>

	{#if all.length === 0}
		<section class="card empty">
			<h2>{m.ongoing_empty_title()}</h2>
			<p>{m.ongoing_empty()}</p>
			<p><a class="button secondary" href={resolve('/(app)')}>{m.listing_back()}</a></p>
		</section>
	{:else}
		<!-- On a wide screen what to do stands beside the rest. -->
		<div class="ongoing-columns">
			<div>
				{#if todo.length > 0 || nowOn.size === 0}
					<section class="group" aria-labelledby="todo-title">
						<h2 id="todo-title" class="group-title">{m.ongoing_todo()}</h2>
						{#if todo.length === 0}
							<p class="muted">{m.ongoing_nothing()}</p>
						{:else}
							<ul class="todo" data-sveltekit-preload-code="viewport">
								{#each todo as step, i (step.home.id)}
									{@const { href, label } = stepButton(step)}
									{@const name = listingName(step.home)}
									<li class="step" class:first={i === 0 && step.today}>
										{@render photo(step.home)}
										<div class="words">
											<h3 class="name">
												<a href={resolve('/(app)/listings/[id]', { id: step.home.id })}>{name}</a>
											</h3>
											<p class="line" class:pressing={pressing(step)}>{stepText(step)}</p>
										</div>
										<!-- One filled button at most: what is due today. -->
										<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in stepButton() -->
										<a class="button" class:secondary={!(i === 0 && step.today)} {href}>
											{label}<span class="visually-hidden">: {name}</span>
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									</li>
								{/each}
							</ul>
						{/if}
						{#if seen.length > 1}
							<p class="compare-seen">
								<a
									class="tap"
									href="{resolve('/(app)/compare')}?ids={seen.map(({ id }) => id).join(',')}"
								>
									{m.ongoing_compare_seen({ count: seen.length })}
								</a>
							</p>
						{/if}
					</section>
				{/if}
			</div>
			<div>
				{#each [{ id: 'signed', title: m.ongoing_signed(), homes: ongoing.signed }, { id: 'waiting', title: m.ongoing_waiting(), homes: ongoing.waiting }, { id: 'saved', title: m.ongoing_saved(), homes: ongoing.saved }] as group (group.id)}
					{#if group.homes.length > 0}
						<section class="group" aria-labelledby="{group.id}-title">
							<h2 id="{group.id}-title" class="group-title" tabindex="-1">
								{group.title} <span class="view-count">{group.homes.length}</span>
							</h2>
							{@render rows(group.homes)}
						</section>
					{/if}
				{/each}
				{#if ongoing.ended.length > 0}
					<details class="ended">
						<summary>
							{m.feed_group_closed()} <span class="view-count">{ongoing.ended.length}</span>
						</summary>
						{@render rows(ongoing.ended)}
					</details>
				{/if}
				<p class="shared-lists">
					<a class="tap" href={resolve('/(app)/shortlists')}>{m.shortlist_title()}</a>
				</p>
			</div>
		</div>
	{/if}
{/if}

{#if told}
	{@const change = told}
	<!-- It waits while it is pointed at or focused. The status line above reads it out. -->
	<div
		class="undo-slip"
		role="group"
		bind:offsetHeight={slipHeight}
		onpointerenter={() => (held = true)}
		onpointerleave={() => (held = false)}
		onfocusin={() => (held = true)}
		onfocusout={() => (held = false)}
	>
		<span class="undo-text">{toldText(change)}</span>
		<form
			method="POST"
			action="?/undoStatus"
			use:enhance={(input) => {
				// Kept: the slip, and what it is about, is gone once it is pressed.
				const undone = change;
				return undoTold(undone, () => {
					told = null;
					held = false;
					said = m.feed_status_undone({ name: undone.name });
					void refocus(() => document.getElementById('saved-title') ?? title);
				})(input);
			}}
		>
			<button type="submit" class="link">{m.feed_undo()}</button>
		</form>
		<button
			type="button"
			class="link close"
			aria-label={m.feed_notice_close()}
			onclick={() => {
				told = null;
				held = false;
				void refocus(() => title);
			}}
		>
			<svg class="search-chip-x" viewBox="0 0 12 12" aria-hidden="true">
				<path d="M3 3l6 6M9 3l-6 6" />
			</svg>
		</button>
	</div>
{/if}

<style>
	.group {
		margin-bottom: 1.5rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.todo {
		display: grid;
		gap: 0.5rem;
	}

	/* What to do: the home, why now, and one button. */
	.step {
		position: relative;
		display: grid;
		/* Pixels: with large text the words need the room. */
		grid-template-columns: 64px minmax(0, 1fr);
		gap: 0.6rem 0.75rem;
		align-items: center;
		margin: 0;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
	}

	.step.first {
		border-color: var(--color-keyline);
	}

	/* The name's link covers the whole step, like a row below; the button lies on it. */
	.step .name a::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.step .button {
		position: relative;
		grid-column: 1 / -1;
		justify-content: center;
		text-align: center;
	}

	.photo {
		display: grid;
		place-items: center;
		width: 64px;
		height: 64px;
		overflow: hidden;
		border-radius: var(--radius);
		background: var(--color-bg);
		color: var(--color-muted);
	}

	.photo :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.photo svg {
		width: 1.75rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.words {
		min-width: 0;
		display: grid;
		gap: 0.1rem;
		overflow-wrap: anywhere;
	}

	.name {
		margin: 0;
		font-family: var(--font-label);
		font-size: 1.2rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		line-height: 1.2;
		text-transform: none;
	}

	.name a {
		color: inherit;
	}

	/* A long title does not make its step taller than the others. */
	.step .name,
	.row .name {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}

	.line {
		margin: 0;
		font-size: 0.95rem;
		color: var(--color-muted);
	}

	.line.pressing {
		color: var(--color-error);
		font-weight: 700;
	}

	.rows li {
		margin: 0;
		border-bottom: 1px solid var(--color-border);
	}

	/* The whole row opens the home. */
	.row {
		position: relative;
		display: grid;
		grid-template-columns: 48px minmax(0, 1fr);
		gap: 0.75rem;
		align-items: center;
		padding: 0.5rem 1.75rem 0.5rem 0;
		color: var(--color-text);
		text-decoration: none;
	}

	.row .photo {
		width: 48px;
		height: 48px;
	}

	.row .name {
		font-size: 1.05rem;
	}

	/* Beside the name, where Hitta's key tag has it on its stub. */
	.score {
		font-family: var(--font-carbon);
		font-size: 1.35rem;
		font-weight: 700;
		color: var(--color-carbon);
	}

	.row:has(.score) {
		grid-template-columns: 48px minmax(0, 1fr) auto;
	}

	.to-move {
		margin: 0;
		padding-left: calc(48px + 0.75rem);
	}

	.to-move a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
	}

	.saved form {
		margin: 0;
		/* Under the words: past the photo and its gap. */
		padding-left: calc(48px + 0.75rem);
	}

	.saved form button {
		min-height: 2.75rem;
	}

	.saved .row,
	li:has(.to-move) .row {
		padding-bottom: 0;
	}

	a.row::after {
		content: '';
		position: absolute;
		right: 0.25rem;
		top: 50%;
		width: 0.6rem;
		height: 0.6rem;
		background: var(--chevron) no-repeat center / contain;
		transform: translateY(-50%) rotate(-90deg);
	}

	@media (hover: hover) {
		a.row:hover .name {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
	}

	.row.pick {
		grid-template-columns: 1.4rem 48px minmax(0, 1fr);
		padding-right: 0;
		cursor: pointer;
	}

	.pick .line {
		font-weight: 400;
	}

	.pick input {
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
		accent-color: var(--color-action);
	}

	.pick:has(input:disabled) {
		opacity: 0.5;
		cursor: default;
	}

	h1:focus:not(:focus-visible) {
		outline: none;
	}

	.tools {
		display: flex;
		gap: 0.5rem;
	}

	.opened-here {
		margin: 0 0 0.75rem;
	}

	.compare-seen,
	.shared-lists {
		margin: 0.5rem 0 0;
		min-height: 2.75rem;
		display: flex;
		align-items: center;
	}

	.ended summary {
		min-height: 2.75rem;
	}

	/* Beside the words where there is room for it. */
	@media (min-width: 40rem) {
		.step {
			grid-template-columns: 64px minmax(0, 1fr) auto;
		}

		.step .button {
			grid-column: auto;
		}
	}

	/* The phone's shell (PHONE_SHELL in src/lib/nav/top-bar.ts): the arrow leaves the picking. */
	@media (max-width: 39.99rem),
		(max-width: 63.99rem) and (max-height: 28rem) and (pointer: coarse) {
		.pick-stop {
			display: none;
		}
	}

	@media (min-width: 64rem) {
		.ongoing-columns {
			display: grid;
			grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
			gap: 0 2.5rem;
			align-items: start;
		}

		.slips {
			max-width: 44.5rem;
		}
	}
</style>
