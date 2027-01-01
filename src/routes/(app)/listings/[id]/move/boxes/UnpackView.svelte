<script lang="ts">
	// Unpacking (issue #380, spec 7.19): one box at a time, in the order to open
	// them, in the room the member is in. Under it every box, room by room. There a
	// box that is done keeps its place until the member leaves, so that nothing
	// moves under the thumb; what was done before is folded below.
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { numberRanges } from '#lib/moving-boxes.ts';
	import {
		doneLabel,
		unpackGroups,
		type Done,
		type DoneAs,
		type UnpackGroup
	} from '#lib/moving-day.ts';
	import { groupKey, nextToUnpack } from '#lib/moving-stage.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ProgressBar from '#lib/ProgressBar.svelte';
	import type { UnpackAt, UnpackItem } from './day-item.ts';

	let {
		here,
		planUrl,
		boxes,
		at = $bindable(),
		skipped,
		folds,
		letterOf,
		stamp,
		ondone,
		onbroken
	}: {
		/** The page's own address. */
		here: string;
		/** Null without a connection, where it does not open. */
		planUrl: string | null;
		boxes: UnpackItem[];
		/** The room and box that show, kept while a box is open. */
		at: UnpackAt;
		/** Boxes the member has put off. */
		skipped: SvelteSet<string>;
		/** Which rooms the member has opened or folded, kept while a box is open. */
		folds: SvelteMap<string, boolean>;
		letterOf: (room: string | null) => string | null;
		/** When and by whom. */
		stamp: (done: Done) => string;
		/** What became of the box; null opens it again. */
		ondone: (item: UnpackItem, as: DoneAs | null) => void;
		/** To the note about what broke, on the box's own page. */
		onbroken: (item: UnpackItem) => void;
	} = $props();

	/** Giving a box away is on its own page: it is seldom, and three buttons crowd a row. */
	const CHOICES = ['unpacked', 'stored'] as const;

	let now = $derived(nextToUnpack(boxes, at.group, skipped, at.box));
	/** What shows stays until this member is done with it, whatever the other phone does. */
	$effect(() => {
		if (!now) return;
		const [group, box] = [groupKey(now.group), now.box.id];
		untrack(() => {
			if (at.group === group && at.box === box) return;
			const from = allGroups.find((one) => groupKey(one) === at.group);
			const finished = from && from !== now?.group && closedIn(from) === 0;
			at = { group, box, finished: finished ? nameOf(from) : null };
		});
	});

	let allGroups = $derived(unpackGroups(boxes));
	const closedIn = (group: UnpackGroup<UnpackItem>) =>
		group.boxes.filter((box) => !box.done).length;
	const nameOf = (group: UnpackGroup<UnpackItem>) =>
		group.first ? m.boxes_mark_open_first() : (group.room ?? m.boxes_no_room());
	let rooms = $derived(allGroups.filter((group) => closedIn(group) > 0));

	/** The next box stands where this one did: the second half of a double tap is not for it. */
	let changedAt = -Infinity;
	function soon(): boolean {
		if (performance.now() - changedAt < 500) return true;
		changedAt = performance.now();
		return false;
	}
	function done(item: UnpackItem, as: DoneAs) {
		if (!soon()) ondone(item, as);
	}
	function skip(item: UnpackItem) {
		if (soon()) return;
		// All have been put off: around again, from the first.
		if (left.every((box) => box.id === item.id || skipped.has(box.id))) skipped.clear();
		skipped.add(item.id);
		at = { ...at, box: null };
	}
	function choose(group: string) {
		for (const box of boxes) skipped.delete(box.id);
		at = { group, box: null, finished: null };
	}

	/** Done before the member came here. One that is opened again takes its place in the list. */
	const before = new SvelteSet(untrack(() => boxes.filter((box) => box.done).map((box) => box.id)));
	$effect(() => {
		for (const box of boxes) if (!box.done) before.delete(box.id);
	});
	let earlier = $derived(boxes.filter((box) => box.done && before.has(box.id)));
	let groups = $derived(unpackGroups(boxes.filter((box) => !earlier.includes(box))));
	let left = $derived(boxes.filter((box) => !box.done));
	let notHere = $derived(left.filter((box) => !box.ticks.in));
	/**
	 * Only when the household ticks what comes in: a box that was only unpacked
	 * counts as here from that moment.
	 */
	let saysHere = $derived(
		notHere.length > 0 && boxes.some(({ ticks, done }) => ticks.in && ticks.in.at !== done?.at)
	);
	let stored = $derived(boxes.filter((box) => box.done?.as === 'stored').map((box) => box.number));
	let broken = $derived(boxes.filter((box) => box.damage.trim()));

	let digits = $derived(String(Math.max(10, ...boxes.map((box) => box.number))).length);
	/** Given away is said here: it has no button of its own in the row. */
	const marksOf = ({ marks, done }: UnpackItem) =>
		[...(done?.as === 'given' ? [doneLabel.given()] : []), ...marks].join(', ');

	const leftText = ({ boxes, alsoFirst }: UnpackGroup<UnpackItem>) => {
		const count = boxes.filter((box) => !box.done).length;
		if (alsoFirst > 0) return m.boxes_unpack_left_first({ count, first: alsoFirst });
		return count === 0 ? m.boxes_unpack_room_done() : m.boxes_unpack_left({ count });
	};
</script>

<h2 id="unpack-title" class="visually-hidden" tabindex="-1">{m.boxes_unpack_title()}</h2>

{#if boxes.length === 0}
	<p>{m.boxes_unpack_empty()}</p>
{:else}
	<div class="so-far">
		<p>
			<strong>
				{left.length === 0
					? m.boxes_unpack_all_done()
					: m.boxes_unpack_so_far({ done: boxes.length - left.length, count: boxes.length })}
			</strong>
			<span class="finished" role="status">
				{at.finished ? m.boxes_unpack_finished({ room: at.finished }) : ''}
			</span>
		</p>
		<ProgressBar done={boxes.length - left.length} total={boxes.length} />
	</div>

	{#if now}
		{@const { group, box } = now}
		<div class="in-room">
			<label for="unpack-room">{m.boxes_unpack_room()}</label>
			<select
				id="unpack-room"
				value={groupKey(group)}
				onchange={(event) => choose(event.currentTarget.value)}
			>
				{#each rooms as one (groupKey(one))}
					<option value={groupKey(one)}>
						{m.boxes_unpack_room_left({ room: nameOf(one), count: closedIn(one) })}
					</option>
				{/each}
			</select>
		</div>
		<section class="now" aria-labelledby="unpack-now">
			<div class="what" aria-live="polite">
				<h3 id="unpack-now">
					<span class="visually-hidden">{box.name}</span>
					<span class="big" aria-hidden="true">{box.number}</span>
					<span class="place">
						{#if box.letter}<span class="room-letter">{box.letter}</span>{/if}
						{box.room ?? m.boxes_no_room()}
					</span>
				</h3>
				<p class="contents" class:muted={!box.contents}>{box.contents || m.boxes_empty_box()}</p>
				<p class="small">
					{[...box.marks, ...(saysHere && !box.ticks.in ? [m.boxes_unpack_not_ticked()] : [])].join(
						', '
					)}
				</p>
			</div>
			<button type="button" class="main" onclick={() => done(box, 'unpacked')}>
				{doneLabel.unpacked()}
			</button>
			<div class="others">
				<button type="button" class="secondary" onclick={() => done(box, 'stored')}>
					{doneLabel.stored()}
				</button>
				{#if left.length > 1}
					<button type="button" class="secondary" onclick={() => skip(box)}>
						{m.boxes_unpack_skip()}
					</button>
				{/if}
			</div>
			<p class="ways">
				<button type="button" class="link" onclick={() => onbroken(box)}>
					{m.boxes_unpack_broken()}
				</button>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
				<a class="tap" href="{here}?unpack&box={box.id}">
					{box.photos === 0
						? m.boxes_open()
						: box.photos === 1
							? m.boxes_unpack_open_photo()
							: m.boxes_unpack_open_photos({ count: box.photos })}
				</a>
			</p>
		</section>
	{:else}
		<section class="now">
			<h3>{m.boxes_unpack_end_title()}</h3>
			<p>{m.boxes_unpack_end({ count: boxes.length })}</p>
			{#if stored.length > 0}
				<p>{m.boxes_unpack_end_stored({ numbers: numberRanges(stored, getLocale()) })}</p>
			{/if}
			{#if broken.length > 0}
				<div>
					<p>{m.boxes_unpack_end_broken()}</p>
					<ul class="broken">
						{#each broken as item (item.id)}
							<li>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
								<a class="tap" href="{here}?unpack&box={item.id}">{item.name}</a>: {item.damage}
							</li>
						{/each}
					</ul>
				</div>
			{/if}
			{#if planUrl}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the page -->
				<a class="button" href={planUrl}>{m.boxes_unpack_end_plan()}</a>
			{/if}
		</section>
	{/if}

	{#if groups.length > 0}<h3 class="all">{m.boxes_unpack_all()}</h3>{/if}
	{#each groups as group, i (groupKey(group))}
		<details
			class="group"
			data-room
			bind:open={
				() => folds.get(groupKey(group)) ?? false, (open) => folds.set(groupKey(group), open)
			}
		>
			<summary>
				<h4 id="unpack-group-{i}">
					{#if group.first}
						{m.boxes_mark_open_first()}
					{:else}
						{#if letterOf(group.room)}<span class="room-letter">{letterOf(group.room)}</span>{/if}
						{group.room ?? m.boxes_no_room()}
					{/if}
				</h4>
				<span class="small">{leftText(group)}</span>
			</summary>
			<ul style:--digits={digits}>
				{#each group.boxes as item (item.id)}
					<li class:done={item.done}>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
						<a id="unpack-box-{item.id}" href="{here}?unpack&box={item.id}">
							<span class="number">
								<span class="visually-hidden">{item.name}</span>
								<span aria-hidden="true">{item.number}</span>
							</span>
							<span class="about">
								{#if group.first}
									<span class="room">{item.room ?? m.boxes_no_room()}</span>
								{/if}
								<span class="held" class:muted={!item.contents}>
									{item.contents || m.boxes_empty_box()}
								</span>
								{#if marksOf(item)}<span class="small">{marksOf(item)}</span>{/if}
							</span>
						</a>
						<div class="choices">
							{#each CHOICES as as (as)}
								<button
									type="button"
									class="secondary"
									id="unpack-{as}-{item.id}"
									aria-pressed={item.done?.as === as}
									aria-label="{doneLabel[as]()}, {item.name}"
									onclick={() => ondone(item, item.done?.as === as ? null : as)}
								>
									{doneLabel[as]()}
								</button>
							{/each}
						</div>
					</li>
				{/each}
			</ul>
		</details>
	{/each}

	{#if earlier.length > 0}
		<details>
			<summary>{m.boxes_unpack_earlier({ count: earlier.length })}</summary>
			<ul style:--digits={digits}>
				{#each earlier as item (item.id)}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
						<a id="unpack-box-{item.id}" href="{here}?unpack&box={item.id}">
							<span class="number">
								<span class="visually-hidden">{item.name}</span>
								<span aria-hidden="true">{item.number}</span>
							</span>
							<span class="about">
								<span class="held">{item.contents || (item.room ?? m.boxes_no_room())}</span>
								{#if item.done}
									<span class="small muted">{doneLabel[item.done.as]()} · {stamp(item.done)}</span>
								{/if}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</details>
	{/if}

	{#if saysHere}
		<p class="small">
			{notHere.length === 1
				? m.boxes_unpack_not_here_one()
				: m.boxes_unpack_not_here({ count: notHere.length })}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page's own address -->
			<a class="tap" href="{here}?day=in">{m.boxes_unpack_not_here_link()}</a>
		</p>
	{/if}
{/if}

<style>
	h2,
	h3,
	h4,
	p {
		margin: 0;
	}

	h3 {
		font-size: 1.2rem;
	}

	h4 {
		font-size: 1rem;
	}

	h3,
	h4 {
		overflow-wrap: anywhere;
	}

	.so-far {
		display: grid;
		gap: 0.3rem;
	}

	.in-room {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.75rem;
	}

	.in-room select {
		flex: 1 1 10rem;
		min-width: 0;
		min-height: 2.75rem;
	}

	.now,
	ul {
		background: var(--color-surface);
		border: 1px solid var(--color-keyline);
		border-radius: var(--radius);
	}

	.now {
		display: grid;
		gap: 0.6rem;
		padding: 0.75rem;
	}

	.now h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
	}

	.so-far p {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
	}

	/* On one line, so that the buttons stay where the thumb is. */
	.finished {
		min-width: 0;
		overflow: hidden;
		color: var(--color-success);
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Read at arm's length, beside the box it is written on. */
	.big {
		font-family: var(--font-carbon);
		font-size: 3rem;
		line-height: 1;
		color: var(--color-carbon);
	}

	/* As high for a short text as for most, so that the buttons stay put. */
	.what {
		display: grid;
		align-content: start;
		gap: 0.3rem;
		min-height: 10rem;
	}

	.contents {
		font-size: 1.15rem;
		white-space: pre-line;
		overflow-wrap: anywhere;
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 6;
		line-clamp: 6;
	}

	.now button,
	.now .button {
		min-height: 2.75rem;
	}

	.now .button {
		justify-self: start;
	}

	.now .main {
		width: 100%;
		min-height: 3.5rem;
	}

	.others {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
		gap: 0.5rem;
	}

	.others button {
		width: 100%;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
	}

	.broken {
		padding: 0;
		background: none;
		border: none;
	}

	.broken li {
		display: block;
		padding: 0.2rem 0;
		border: none;
		overflow-wrap: anywhere;
	}

	.broken li > a {
		display: inline;
		text-decoration: underline;
	}

	.all {
		margin-top: 0.5rem;
		font-size: 1rem;
	}

	.group summary {
		padding-block: 0.4rem;
	}

	.group summary h4 {
		display: inline;
		margin-right: 0.6rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: grid;
		gap: 0.35rem;
		margin: 0;
		padding: 0.6rem 0.75rem;
	}

	li + li {
		border-top: 1px solid var(--color-border);
	}

	li > a {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		gap: 0.25rem 0.75rem;
		min-height: 2.75rem;
		color: var(--color-text);
		text-decoration: none;
	}

	@media (hover: hover) {
		li > a:hover .held {
			text-decoration: underline;
			text-underline-offset: 0.15em;
		}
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
		flex: 1 1 8rem;
		gap: 0.1rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.room {
		font-weight: 700;
	}

	.held {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.done .held {
		color: var(--color-muted);
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
		gap: 0.5rem;
	}

	.choices button {
		justify-self: stretch;
		min-height: 2.75rem;
	}

	.choices button[aria-pressed='true'] {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-text);
	}

	/* High contrast mode drops the fill, so the system's own marks the choice. */
	@media (forced-colors: active) {
		.choices button[aria-pressed='true'] {
			forced-color-adjust: none;
			border-color: Highlight;
			background: Highlight;
			color: HighlightText;
		}
	}

	summary {
		min-height: 2.75rem;
		align-content: center;
	}
</style>
