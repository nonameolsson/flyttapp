<script lang="ts">
	// Moving day (issue #355, spec 7.19): the boxes and the furniture to tick off,
	// at the old home as they are carried out or at the new one as they come in,
	// with what is left at the top. Which end is in the address (`?day=`), so
	// changing it asks the server nothing.
	import { flushSync, untrack, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { isBoxNumber } from '#lib/moving-boxes.ts';
	import { ENDS, ticksOut, type End, type Ticks } from '#lib/moving-day.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DayItem } from './day-item.ts';

	let {
		end,
		here,
		boxes,
		pieces,
		onlyLeft,
		kept,
		stamp,
		ontick,
		onmake,
		papers
	}: {
		end: End;
		/** The page's own address. */
		here: string;
		boxes: DayItem[];
		pieces: DayItem[];
		/** Opens with only what is left. */
		onlyLeft: boolean;
		/** The boxes are on this phone too, for a place without reception. */
		kept: boolean;
		/** When and by whom something was ticked. */
		stamp: (tick: NonNullable<Ticks[End]>) => string;
		ontick: (item: DayItem, end: End) => void;
		/** Makes the box of a label printed in advance, and ticks it off. */
		onmake: (number: number) => void;
		/** Lists and signs to print. */
		papers: Snippet;
	} = $props();

	const endLabel = { out: () => m.boxes_day_out(), in: () => m.boxes_day_in() };
	let left = $derived(boxes.filter((item) => !item.ticks[end]));
	let piecesLeft = $derived(pieces.filter((item) => !item.ticks[end]));
	/** Whether to say what has not been carried out, at the new home. */
	let saysOut = $derived(end === 'in' && ticksOut([...boxes, ...pieces]));

	const boxesLeft = (count: number) => {
		if (end === 'out')
			return count === 0
				? m.boxes_left_out_none()
				: count === 1
					? m.boxes_left_out_one()
					: m.boxes_left_out({ count });
		return count === 0
			? m.boxes_left_in_none()
			: count === 1
				? m.boxes_left_in_one()
				: m.boxes_left_in({ count });
	};
	const furnitureLeft = (count: number) => {
		if (end === 'out')
			return count === 0
				? m.boxes_pieces_left_out_none()
				: count === 1
					? m.boxes_pieces_left_out_one()
					: m.boxes_pieces_left_out({ count });
		return count === 0
			? m.boxes_pieces_left_in_none()
			: count === 1
				? m.boxes_pieces_left_in_one()
				: m.boxes_pieces_left_in({ count });
	};

	const tickedHere = () =>
		new Set([...boxes, ...pieces].filter((item) => item.ticks[end]).map(({ id }) => id));
	let digits = $derived(String(Math.max(10, ...boxes.map((item) => item.number ?? 0))).length);
	let filtering = $state(untrack(() => onlyLeft));
	/** Ticked when the choice was made. What is ticked after that keeps its place under the thumb. */
	let away = $state.raw(untrack(tickedHere));
	let awayAt = untrack(() => end);
	$effect.pre(() => {
		if (end === awayAt) return;
		awayAt = end;
		away = untrack(tickedHere);
	});
	const shown = (items: DayItem[]) =>
		filtering ? items.filter((item) => !item.ticks[end] || !away.has(item.id)) : items;
	let shownBoxes = $derived(shown(boxes));
	let shownPieces = $derived(shown(pieces));

	function filter(on: boolean) {
		away = tickedHere();
		filtering = on;
	}

	let wanted = $state('');
	let noBox = $state<string | null>(null);

	function show(id: string) {
		const row = document.getElementById(`day-${id}`);
		row?.scrollIntoView({ block: 'center' });
		row?.focus({ preventScroll: true });
	}

	function jump(event: SubmitEvent) {
		event.preventDefault();
		const typed = wanted.trim();
		if (!typed) return;
		const box = boxes.find((item) => String(item.number) === typed);
		if (!box) {
			noBox = typed;
			return;
		}
		wanted = '';
		// It may be one that is not shown now.
		if (!shownBoxes.includes(box)) filtering = false;
		flushSync();
		show(box.id);
	}

	let makes = $derived(noBox && isBoxNumber(Number(noBox)) ? Number(noBox) : null);
	function make() {
		if (makes === null) return;
		const number = makes;
		onmake(number);
		noBox = null;
		wanted = '';
		flushSync();
		const made = boxes.find((item) => item.number === number);
		if (made) show(made.id);
	}
</script>

{#snippet rows(items: DayItem[])}
	<ul style:--digits={digits}>
		{#each items as item (item.id)}
			{@const ticked = item.ticks[end]}
			<li>
				<button
					type="button"
					id="day-{item.id}"
					aria-pressed={ticked !== null}
					onclick={() => ontick(item, end)}
				>
					{#if item.number !== null}
						<span class="number">
							<span class="visually-hidden">{item.name}</span>
							<span aria-hidden="true">{item.number}</span>
						</span>
					{/if}
					<span class="about">
						<span class="room">
							{#if item.number === null}
								{item.name}
							{:else}
								{#if item.letter}<span class="room-letter">{item.letter}</span>{/if}
								{item.room ?? m.boxes_no_room()}
							{/if}
						</span>
						{#if item.tape || item.marks.length > 0}
							<span class="small">
								{[item.tape, ...item.marks].filter(Boolean).join(', ')}
							</span>
						{/if}
						<!-- The line is always there, so that a tick moves nothing under the thumb. -->
						<span class="small state">
							{#if ticked?.waiting}
								{m.boxes_day_not_sent()}
							{:else if ticked}
								{stamp(ticked)}
							{:else if saysOut && !item.ticks.out}
								{m.boxes_day_still_there()}
							{/if}
						</span>
					</span>
					<svg class="tick" viewBox="0 0 24 24" aria-hidden="true">
						<rect x="2" y="2" width="20" height="20" rx="3" />
						{#if ticked}<path d="M6.5 12.5l4 4 7-9" />{/if}
					</svg>
				</button>
			</li>
		{/each}
	</ul>
{/snippet}

<h2 id="day-title" tabindex="-1">{m.boxes_day_title()}</h2>

<div class="where">
	<p id="day-where">{m.boxes_day_where()}</p>
	<nav class="ends" aria-labelledby="day-where">
		{#each ENDS as one (one)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the page's own address -->
			<a
				href="{here}?day={one}"
				aria-current={one === end ? 'page' : undefined}
				data-sveltekit-replacestate
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
			>
				{endLabel[one]()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/each}
	</nav>
</div>

{#if boxes.length === 0 && pieces.length === 0}
	<p class="intro">{m.boxes_day_empty()}</p>
{:else}
	<section class="left" aria-label={endLabel[end]()}>
		{#if boxes.length > 0}
			<p class="count">{boxesLeft(left.length)}</p>
		{/if}
		{#if pieces.length > 0}
			<p class="count">{furnitureLeft(piecesLeft.length)}</p>
		{/if}
	</section>

	{#if kept}<p class="small muted">{m.boxes_offline_ready()}</p>{/if}
	<p class="intro">{end === 'out' ? m.boxes_day_intro_out() : m.boxes_day_intro_in()}</p>

	<div class="filter" role="group" aria-label={m.boxes_show_label()}>
		<button type="button" class="secondary" aria-pressed={!filtering} onclick={() => filter(false)}>
			{m.boxes_show_all()}
		</button>
		<button type="button" class="secondary" aria-pressed={filtering} onclick={() => filter(true)}>
			{m.boxes_show_left()}
		</button>
	</div>

	{#if boxes.length > 0}
		<form class="jump" onsubmit={jump}>
			<label for="day-jump">{m.boxes_day_jump()}</label>
			<div>
				<input
					id="day-jump"
					type="text"
					inputmode="numeric"
					autocomplete="off"
					maxlength="3"
					aria-invalid={noBox ? 'true' : undefined}
					aria-describedby={noBox ? 'day-jump-problem' : undefined}
					oninput={() => (noBox = null)}
					bind:value={wanted}
				/>
				<button type="submit" class="secondary">{m.boxes_day_jump_go()}</button>
			</div>
			{#if noBox}
				<p id="day-jump-problem" class="error small" role="alert">
					{m.boxes_scan_no_box({ number: noBox })}
				</p>
				{#if makes !== null}
					<button type="button" class="secondary make" onclick={make}>
						{m.boxes_scan_make_tick({ number: makes })}
					</button>
				{/if}
			{/if}
		</form>
		{#if shownBoxes.length > 0}
			<h3>{m.boxes_day_ticks()}</h3>
			{@render rows(shownBoxes)}
		{/if}
	{/if}
	{#if shownPieces.length > 0}
		<h3>{m.boxes_day_pieces()}</h3>
		<p class="small muted">
			{m.boxes_day_pieces_hint()}
			<a class="tap" href={resolve('/(app)/us/furniture')}>{m.boxes_day_pieces_list()}</a>
		</p>
		{@render rows(shownPieces)}
	{/if}
	{#if shownBoxes.length === 0 && shownPieces.length === 0}
		<p class="intro">{m.boxes_show_none()}</p>
	{/if}
	{#if boxes.length > 0}{@render papers()}{/if}
{/if}

<style>
	h2,
	h3,
	p {
		margin: 0;
	}

	h2 {
		font-size: 1.2rem;
	}

	h3 {
		font-size: 1rem;
	}

	.ends {
		display: grid;
		/* Above each other when a name would be split. */
		grid-template-columns: repeat(auto-fit, minmax(min(8.5rem, 100%), 1fr));
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
		overflow: hidden;
	}

	.ends a {
		display: grid;
		place-items: center;
		min-height: 2.75rem;
		padding: 0.4rem 0.6rem;
		background: var(--color-surface);
		color: var(--color-text);
		text-align: center;
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	.ends a[aria-current] {
		background: var(--color-accent);
		color: var(--color-accent-text);
		font-weight: 700;
	}

	/* High contrast mode drops the fill, so the system's own marks the choice. */
	@media (forced-colors: active) {
		.ends a[aria-current] {
			forced-color-adjust: none;
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}

	/* The outline would be cut by the frame. */
	.ends a:focus-visible {
		outline-offset: -4px;
	}

	.left {
		display: grid;
		gap: 0.4rem;
		padding: 0.75rem;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.count {
		font-family: var(--font-carbon);
		font-size: 1.15rem;
		font-weight: 700;
		color: var(--color-carbon);
	}

	.where {
		display: grid;
		gap: 0.3rem;
	}

	#day-where {
		font-weight: 700;
	}

	.filter {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.filter button {
		min-height: 2.75rem;
	}

	.filter button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	@media (forced-colors: active) {
		.filter button[aria-pressed='true'] {
			forced-color-adjust: none;
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}

	.make {
		justify-self: start;
	}

	.jump {
		display: grid;
		gap: 0.3rem;
		margin: 0;
	}

	.jump div {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.jump input {
		width: 6rem;
	}

	.jump input,
	.jump button {
		min-height: 2.75rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	li {
		margin: 0;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	/* A whole row to hit, with a glove on or a box under the arm. */
	li > button {
		display: flex;
		/* With very large text the tick goes under the words, instead of splitting them. */
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		min-height: 4.25rem;
		padding: 0.6rem 0.75rem;
		background: none;
		border: none;
		border-radius: 0;
		color: var(--color-text);
		font-family: inherit;
		font-size: 1rem;
		font-weight: 400;
		letter-spacing: normal;
		text-align: left;
		text-transform: none;
	}

	li > button:focus-visible {
		outline-offset: -3px;
	}

	.number {
		flex: 0 0 calc(var(--digits, 2) * 1.2rem);
		font-family: var(--font-carbon);
		font-size: 1.9rem;
		font-weight: 700;
		line-height: 1.05;
		color: var(--color-carbon);
	}

	.about {
		display: grid;
		flex: 1 1 7rem;
		gap: 0.1rem;
		min-width: 0;
	}

	.about .small {
		font-size: 0.9rem;
	}

	.room {
		font-weight: 700;
		overflow-wrap: anywhere;
	}

	.state {
		min-height: 1.3em;
		color: var(--color-muted);
	}

	.tick {
		flex: none;
		margin-left: auto;
		width: min(2.25rem, 48px);
		height: min(2.25rem, 48px);
		fill: none;
		stroke: var(--color-text);
		stroke-width: 1.5;
	}

	[aria-pressed='true'] .tick rect {
		fill: var(--color-accent);
		stroke: var(--color-accent);
	}

	.tick path {
		stroke: var(--color-accent-text);
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
